#include "../reporting/upload_queue.h"
#include "../common/declarations.cpp"

#include <iostream>
#include <string>
#include <unordered_map>
#include <mutex>
#include <cstdlib>
#include <nlohmann/json.hpp>

namespace disklens::jobs {
namespace {

using namespace std;
using json = nlohmann::json;

enum class JobStatus {
    QUEUED,
    RUNNING,
    PAUSED,
    COMPLETED,
    CANCELLED,
    FAILED
};

struct JobRecord {
    string jobId;
    string command;
    string path;
    string scanMode;
    string scannerPath;
    JobStatus status;
};

mutex jobMutex;
unordered_map<string, JobRecord> jobStore;
string activeJobId;
string lastLoggedJobId;
int lastLoggedProgress = -1;

bool isValidScanMode(const string& scanMode) {
    return scanMode == "quick_scan" ||
           scanMode == "custom_scan" ||
           scanMode == "full_scan" ||
           scanMode == "scheduled_scan";
}

bool mapScanCommand(const string& rawCommand, const string& scanMode, string& outCommand) {
    if (!isValidScanMode(scanMode)) {
        return false;
    }
    if (rawCommand.empty() || rawCommand == "scan") {
        outCommand = (scanMode == "quick_scan") ? "QUICK_SCAN" : "CUSTOM_SCAN";
        return true;
    }
    outCommand = rawCommand;
    return true;
}

string defaultQuickScanPath() {
#ifdef _WIN32
    if (const char* userProfile = getenv("USERPROFILE"); userProfile != nullptr && userProfile[0] != '\0') {
        return string(userProfile);
    }
#else
    if (const char* homeEnv = getenv("HOME"); homeEnv != nullptr && homeEnv[0] != '\0') {
        return string(homeEnv);
    }
#endif
    return "";
}

}  // namespace

bool createJob(const string& jobData) {
    json job;

    try {
        job = json::parse(jobData);
    } catch (...) {
        security::rejectCommand("", "Invalid job JSON data");
        reporting::reportError("", "Invalid job JSON data", "");
        return false;
    }

    if (!job.contains("jobId") || !job.contains("command") || !job.contains("scanMode")) {
        security::rejectCommand("", "Required job fields are missing");
        reporting::reportError("", "Required job fields are missing", "");
        return false;
    }

    const AgentConfig cfg = agent::getConfig();
    if (cfg.scannerPath.empty() || cfg.scannerSha256.empty() || cfg.allowedScanRoots.empty()) {
        logger::logError("JobManager: scannerPath, scannerSha256, or allowedScanRoots missing in AgentConfig");
        security::rejectCommand("", "Agent scanner configuration is incomplete");
        reporting::reportError("", "Agent scanner configuration is incomplete", "");
        return false;
    }

    string jobId;
    string rawCommand;
    string path;
    string scanMode;
    bool userPermission = false;

    try {
        jobId = job["jobId"].get<string>();
        rawCommand = job["command"].get<string>();
        scanMode = job["scanMode"].get<string>();

        if (job.contains("path") && job["path"].is_string()) {
            path = job["path"].get<string>();
        }
        if (job.contains("userPermission") && job["userPermission"].is_boolean()) {
            userPermission = job["userPermission"].get<bool>();
        }
    } catch (...) {
        security::rejectCommand("", "Invalid job field types");
        reporting::reportError("", "Invalid job field types", "");
        return false;
    }

    if (!isValidScanMode(scanMode)) {
        security::rejectCommand(rawCommand, "Invalid scan mode");
        reporting::reportError(jobId, "Invalid scan mode", "");
        return false;
    }

    string command;
    if (!mapScanCommand(rawCommand, scanMode, command)) {
        security::rejectCommand(rawCommand, "Invalid scan mode");
        reporting::reportError(jobId, "Invalid scan mode", "");
        return false;
    }

    if (scanMode == "quick_scan" && path.empty()) {
        path = defaultQuickScanPath();
    } else if (scanMode == "full_scan" && path.empty()) {
#ifdef _WIN32
        path = "C:\\";
#else
        path = "/";
#endif
    } else if (scanMode == "full_scan" && !userPermission) {
        security::rejectCommand(command, "Full scan requires user permission");
        reporting::reportError(jobId, "Full scan requires user permission", "");
        return false;
    }

    if (jobId.empty() || command.empty() || path.empty() || scanMode.empty()) {
        security::rejectCommand(command, "Empty job information");
        reporting::reportError(jobId, "Empty job information", "");
        return false;
    }

    if (!security::validateCommand(command) || !security::isCommandAllowed(command)) {
        security::rejectCommand(command, "Command is not allowed");
        reporting::reportError(jobId, "Command is not allowed", "");
        return false;
    }

    if (!security::validatePath(path) || !security::preventPathTraversal(path)) {
        security::rejectCommand(command, "Invalid or unsafe scan path");
        reporting::reportError(jobId, "Invalid or unsafe scan path", "");
        return false;
    }

    if (!security::validateScanScope(path, cfg.allowedScanRoots)) {
        security::rejectCommand(command, "Scan path is outside allowed scope");
        reporting::reportError(jobId, "Scan path is outside allowed scope", "");
        return false;
    }

    {
        lock_guard<mutex> lock(jobMutex);

        if (jobStore.find(jobId) != jobStore.end()) {
            security::rejectCommand(command, "Duplicate job ID");
            reporting::reportError(jobId, "Duplicate job ID", "");
            return false;
        }

        if (!addJob(jobId, command, path, scanMode)) {
            return false;
        }

        jobStore.emplace(
            jobId,
            JobRecord{jobId, command, path, scanMode, cfg.scannerPath, JobStatus::QUEUED}
        );
    }

    json okOut = {
        {"module", "job_manager"},
        {"action", "createJob"},
        {"status", "queued"},
        {"jobId", jobId},
        {"scanMode", scanMode}
    };
    cout << okOut.dump() << endl;
    return true;
}

bool startJob() {
    {
        unique_lock<mutex> lock(jobMutex);
        if (!activeJobId.empty()) {
            string currentActive = activeJobId;
            lock.unlock();
            int currentProgress = scanner::getProgress(currentActive);
            lock.lock();

            if (currentProgress >= 0 && currentProgress < 100) {
                HttpResponse stResp = api::get("/api/agents/jobs/" + currentActive + "/status", "");
                if (stResp.status == 401 && auth::authenticateAgent()) {
                    stResp = api::get("/api/agents/jobs/" + currentActive + "/status", "");
                }
                if (stResp.status >= 200 && stResp.status < 300 && !stResp.body.empty()) {
                    try {
                        json stJson = json::parse(stResp.body);
                        if (stJson.value("status", "") == "cancelled") {
                            lock.unlock();
                            scanner::stopAndCollectResults(currentActive);
                            lock.lock();
                            auto it = jobStore.find(currentActive);
                            if (it != jobStore.end()) {
                                it->second.status = JobStatus::CANCELLED;
                            }
                            if (activeJobId == currentActive) {
                                activeJobId.clear();
                                lastLoggedJobId.clear();
                                lastLoggedProgress = -1;
                            }
                            return false;
                        }
                    } catch (...) {
                    }
                }
                if (lastLoggedJobId != activeJobId || lastLoggedProgress != currentProgress) {
                    cout << "[SCAN] " << currentProgress << "% running (" << activeJobId << ")" << endl;
                    lastLoggedJobId = activeJobId;
                    lastLoggedProgress = currentProgress;
                }
                return false;
            }

            // Previous active scan already finished or crashed; update status and free active slot
            auto activeIt = jobStore.find(currentActive);
            if (activeIt != jobStore.end() &&
                (activeIt->second.status == JobStatus::RUNNING ||
                 activeIt->second.status == JobStatus::PAUSED)) {
                activeIt->second.status = (currentProgress == 100)
                                              ? JobStatus::COMPLETED
                                              : JobStatus::FAILED;
            }
            if (activeJobId == currentActive) {
                activeJobId.clear();
                lastLoggedJobId.clear();
                lastLoggedProgress = -1;
            }
        }
    }

    const AgentConfig cfg = agent::getConfig();
    if (cfg.scannerPath.empty() || cfg.scannerSha256.empty() || cfg.allowedScanRoots.empty()) {
        logger::logError("JobManager: scannerPath, scannerSha256, or allowedScanRoots missing in AgentConfig");
        reporting::reportError("", "Agent scanner configuration is incomplete", "");
        return false;
    }

    uploads::resume();
    // Prefer local queued job first; poll backend if local queue is empty
    string jobData = getNextJob();
    bool fromBackend = false;

    if (jobData.empty()) {
        HttpResponse response = api::get("/api/agents/jobs/next", "");
        if (response.status == 401 && auth::authenticateAgent()) {
            response = api::get("/api/agents/jobs/next", "");
        }
        if (response.status < 200 || response.status >= 300) {
            logger::logError("JobManager: failed to fetch next job, HTTP status " +
                             to_string(response.status));
            reporting::reportError("", "Failed to fetch next job from backend", "");
            return false;
        }
        jobData = response.body;
        fromBackend = true;
    }

    if (jobData.empty()) {
        return false;
    }

    json job;
    string jobId;
    string rawCommand;
    string path;
    string scanMode = "quick_scan";
    bool userPermission = false;
    bool includeHidden = true;
    bool hashDuplicates = true;
    bool ignorePackages = true;

    try {
        job = json::parse(jobData);
        jobId = job.at("jobId").get<string>();
        if (job.contains("path") && job["path"].is_string()) {
            path = job["path"].get<string>();
        }
        if (job.contains("command") && job["command"].is_string()) {
            rawCommand = job["command"].get<string>();
        }
        if (job.contains("scanMode") && job["scanMode"].is_string()) {
            scanMode = job["scanMode"].get<string>();
        }
        if (job.contains("userPermission") && job["userPermission"].is_boolean()) {
            userPermission = job["userPermission"].get<bool>();
        }
        if (job.contains("options") && job["options"].is_object()) {
            const auto& opts = job["options"];
            includeHidden = opts.value("includeHidden", true);
            hashDuplicates = opts.value("hashDuplicates", true);
            ignorePackages = opts.value("ignorePackages", true);
        }
    } catch (...) {
        reporting::reportError("", "Invalid job data received", "");
        return false;
    }

    string command;
    if (!mapScanCommand(rawCommand, scanMode, command)) {
        security::rejectCommand(rawCommand, "Unknown scan mode");
        reporting::reportError(jobId, "Unknown scan mode", "");
        if (fromBackend && utility::isSafeId(jobId)) {
            reporting::reportCompleted(jobId, "failed");
        }
        return false;
    }

    if (scanMode == "quick_scan" && path.empty()) {
        path = defaultQuickScanPath();
    } else if (scanMode == "full_scan" && path.empty()) {
#ifdef _WIN32
        path = "C:\\";
#else
        path = "/";
#endif
    }

    // Validate backend-fetched jobs before executing
    if (fromBackend) {
        if (scanMode == "full_scan" && !userPermission) {
            security::rejectCommand(command, "Full scan requires user permission");
            reporting::reportError(jobId, "Full scan requires user permission", "");
            if (utility::isSafeId(jobId)) {
                reporting::reportCompleted(jobId, "failed");
            }
            return false;
        }
        if (path.empty() ||
            !security::validateCommand(command) || !security::isCommandAllowed(command) ||
            !security::validatePath(path) || !security::preventPathTraversal(path) ||
            !security::validateScanScope(path, cfg.allowedScanRoots)) {
            security::rejectCommand(command, "Backend job failed validation");
            reporting::reportError(jobId, "Backend job failed validation", "");
            if (utility::isSafeId(jobId)) {
                reporting::reportCompleted(jobId, "failed");
            }
            return false;
        }
    }

    {
        lock_guard<mutex> lock(jobMutex);

        auto it = jobStore.find(jobId);
        if (it == jobStore.end()) {
            jobStore.emplace(
                jobId,
                JobRecord{jobId, command, path, scanMode, cfg.scannerPath, JobStatus::QUEUED}
            );
            it = jobStore.find(jobId);
        } else if (it->second.status != JobStatus::QUEUED) {
            return false;
        }

        it->second.scannerPath = cfg.scannerPath;
        activeJobId = jobId;
    }

    if (!scanner::initializeScanner(cfg.scannerPath)) {
        lock_guard<mutex> lock(jobMutex);
        jobStore[jobId].status = JobStatus::FAILED;
        activeJobId.clear();
        reporting::reportError(jobId, "Scanner initialization failed", "");
        reporting::reportCompleted(jobId, "failed");
        return false;
    }

    if (!scanner::startScan(jobId, path, scanMode, includeHidden, hashDuplicates, ignorePackages)) {
        lock_guard<mutex> lock(jobMutex);
        jobStore[jobId].status = JobStatus::FAILED;
        activeJobId.clear();
        reporting::reportError(jobId, "Failed to start scan", "");
        reporting::reportCompleted(jobId, "failed");
        return false;
    }

    {
        lock_guard<mutex> lock(jobMutex);
        jobStore[jobId].status = JobStatus::RUNNING;
    }

    reporting::reportScanStarted(jobId);

    cout << "[SCAN] Started " << scanMode << " on " << path << " (job " << jobId << ")" << endl;
    return true;
}

bool pauseJob(const string& jobId) {
    {
        lock_guard<mutex> lock(jobMutex);
        auto it = jobStore.find(jobId);
        if (it == jobStore.end() ||
            it->second.status != JobStatus::RUNNING ||
            activeJobId != jobId) {
            return false;
        }
    }

    if (!scanner::pauseScan(jobId)) {
        reporting::reportError(jobId, "Failed to pause scan", "");
        return false;
    }

    {
        lock_guard<mutex> lock(jobMutex);
        auto it = jobStore.find(jobId);
        if (it == jobStore.end()) {
            return false;
        }
        it->second.status = JobStatus::PAUSED;
    }

    json okOut = {
        {"module", "job_manager"},
        {"action", "pauseJob"},
        {"status", "paused"},
        {"jobId", jobId}
    };
    cout << okOut.dump() << endl;
    return true;
}

bool resumeJob(const string& jobId) {
    string scanPath;
    string scanMode;

    {
        lock_guard<mutex> lock(jobMutex);
        auto it = jobStore.find(jobId);
        if (it == jobStore.end() ||
            it->second.status != JobStatus::PAUSED ||
            activeJobId != jobId) {
            return false;
        }
        scanPath = it->second.path;
        scanMode = it->second.scanMode;
    }

    // Resume through scan_manager::startScan (resumes paused scan via scanner_bridge)
    if (!scanner::startScan(jobId, scanPath, scanMode)) {
        reporting::reportError(jobId, "Failed to resume scan", "");
        return false;
    }

    {
        lock_guard<mutex> lock(jobMutex);
        auto it = jobStore.find(jobId);
        if (it == jobStore.end()) {
            return false;
        }
        it->second.status = JobStatus::RUNNING;
    }

    json okOut = {
        {"module", "job_manager"},
        {"action", "resumeJob"},
        {"status", "running"},
        {"jobId", jobId}
    };
    cout << okOut.dump() << endl;
    return true;
}

bool cancelJob(const string& jobId) {
    JobStatus currentStatus;

    {
        lock_guard<mutex> lock(jobMutex);
        auto it = jobStore.find(jobId);
        if (it == jobStore.end()) {
            return false;
        }

        currentStatus = it->second.status;
        if (currentStatus == JobStatus::COMPLETED ||
            currentStatus == JobStatus::CANCELLED ||
            currentStatus == JobStatus::FAILED) {
            return false;
        }
    }

    if (currentStatus == JobStatus::RUNNING || currentStatus == JobStatus::PAUSED) {
        if (!scanner::stopScan(jobId)) {
            reporting::reportError(jobId, "Failed to stop scanner during cancel", "");
            return false;
        }
    } else if (currentStatus == JobStatus::QUEUED) {
        if (!removeJob(jobId)) {
            return false;
        }
    }

    {
        lock_guard<mutex> lock(jobMutex);
        auto it = jobStore.find(jobId);
        if (it == jobStore.end()) {
            return false;
        }
        it->second.status = JobStatus::CANCELLED;
        if (activeJobId == jobId) {
            activeJobId.clear();
        }
    }

    reporting::reportCompleted(jobId, "cancelled");

    json okOut = {
        {"module", "job_manager"},
        {"action", "cancelJob"},
        {"status", "cancelled"},
        {"jobId", jobId}
    };
    cout << okOut.dump() << endl;
    return true;
}

}  // namespace disklens::jobs
