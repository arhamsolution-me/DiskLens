#include <iostream>
#include <string>
#include <unordered_map>
#include <mutex>
#include <cstdlib>
#include <nlohmann/json.hpp>

using namespace std;
using json = nlohmann::json;

// Developer 1 - Error Reporter
extern void reportError(const string& jobId, const string& message);

// Developer 2 - Command Validator
extern bool validateCommand(const string& command);
extern bool isCommandAllowed(const string& command);
extern void rejectCommand(const string& command, const string& reason);

// Developer 2 - Path Validator
extern bool validatePath(const string& path);
extern bool preventPathTraversal(const string& path);
extern bool validateScanScope(const string& path);

// Developer 3 - API Client
extern string get(const string& endpoint);

// Developer 4 - Job Queue
extern bool addJob(const string& jobId,
                   const string& command,
                   const string& path,
                   const string& scanMode);
extern bool removeJob(const string& jobId);
extern string getNextJob();

// Developer 4 - Scan Manager
extern bool initializeScanner(const string& scannerExecutablePath);
extern bool startScan(const string& jobId,
                      const string& path,
                      const string& scanMode);
extern bool pauseScan(const string& jobId);
extern bool stopScan(const string& jobId);
extern int getProgress(const string& jobId);

// Developer 4 - Result Reporter
extern bool reportScanStarted(const string& jobId);
extern bool reportCompleted(const string& jobId, const string& finalStatus);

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

static mutex jobMutex;
static unordered_map<string, JobRecord> jobStore;
static string activeJobId;

bool createJob(const string& jobData) {
    json job;

    try {
        job = json::parse(jobData);
    } catch (...) {
        rejectCommand("", "Invalid job JSON data");
        reportError("", "Invalid job JSON data");
        return false;
    }

    if (!job.contains("jobId") || !job.contains("command") || !job.contains("scanMode")) {
        rejectCommand("", "Required job fields are missing");
        reportError("", "Required job fields are missing");
        return false;
    }

    string jobId;
    string command;
    string path;
    string scanMode;
    string scannerPath = "./build/disklens_scanner";
    bool userPermission = false;

    try {
        jobId = job["jobId"].get<string>();
        command = job["command"].get<string>();
        scanMode = job["scanMode"].get<string>();

        if (job.contains("path") && job["path"].is_string()) {
            path = job["path"].get<string>();
        }
        if (job.contains("scannerPath") && job["scannerPath"].is_string()) {
            scannerPath = job["scannerPath"].get<string>();
        }
        if (job.contains("userPermission") && job["userPermission"].is_boolean()) {
            userPermission = job["userPermission"].get<bool>();
        }
    } catch (...) {
        rejectCommand("", "Invalid job field types");
        reportError("", "Invalid job field types");
        return false;
    }

    // Handle scan mode defaults for the 3 primary scan modes (quick_scan, custom_scan, full_scan)
    if (scanMode == "quick_scan" && path.empty()) {
        const char* homeEnv = getenv("HOME");
        path = (homeEnv != nullptr && homeEnv[0] != '\0') ? string(homeEnv) : "/home";
    } else if (scanMode == "full_scan") {
        if (!userPermission) {
            rejectCommand(command, "Full scan requires user permission");
            reportError(jobId, "Full scan requires user permission");
            return false;
        }
        if (path.empty()) {
            path = "/";
        }
    }

    if (jobId.empty() || command.empty() || path.empty() || scanMode.empty()) {
        rejectCommand(command, "Empty job information");
        reportError(jobId, "Empty job information");
        return false;
    }

    if (scanMode != "quick_scan" &&
        scanMode != "custom_scan" &&
        scanMode != "full_scan" &&
        scanMode != "scheduled_scan") {
        rejectCommand(command, "Invalid scan mode");
        reportError(jobId, "Invalid scan mode");
        return false;
    }

    if (!validateCommand(command) || !isCommandAllowed(command)) {
        rejectCommand(command, "Command is not allowed");
        reportError(jobId, "Command is not allowed");
        return false;
    }

    if (!validatePath(path) || !preventPathTraversal(path)) {
        rejectCommand(command, "Invalid or unsafe scan path");
        reportError(jobId, "Invalid or unsafe scan path");
        return false;
    }

    // For custom_scan / quick_scan / scheduled_scan, validateScanScope blocks whole-PC paths;
    // full_scan is allowed only when userPermission == true (verified above).
    if (scanMode != "full_scan" && !validateScanScope(path)) {
        rejectCommand(command, "Scan path is outside allowed scope");
        reportError(jobId, "Scan path is outside allowed scope");
        return false;
    }

    {
        lock_guard<mutex> lock(jobMutex);

        if (jobStore.find(jobId) != jobStore.end()) {
            rejectCommand(command, "Duplicate job ID");
            reportError(jobId, "Duplicate job ID");
            return false;
        }

        if (!addJob(jobId, command, path, scanMode)) {
            return false;
        }

        jobStore.emplace(
            jobId,
            JobRecord{jobId, command, path, scanMode, scannerPath, JobStatus::QUEUED}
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
            int currentProgress = getProgress(currentActive);
            lock.lock();

            if (currentProgress >= 0 && currentProgress < 100) {
                json errOut = {
                    {"module", "job_manager"},
                    {"action", "startJob"},
                    {"status", "error"},
                    {"message", "Another job is already active"},
                    {"activeJobId", activeJobId}
                };
                cerr << errOut.dump() << endl;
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
            }
        }
    }

    // Prefer local queued job first; poll backend if local queue is empty
    string jobData = getNextJob();
    bool fromBackend = false;

    if (jobData.empty()) {
        jobData = get("/api/agents/jobs/next");
        fromBackend = true;
    }

    if (jobData.empty()) {
        json infoOut = {
            {"module", "job_manager"},
            {"action", "startJob"},
            {"status", "idle"},
            {"message", "No job available"}
        };
        cout << infoOut.dump() << endl;
        return false;
    }

    json job;
    string jobId;
    string command = "scan";
    string path;
    string scanMode = "quick_scan";
    string scannerPath;
    bool userPermission = false;

    try {
        job = json::parse(jobData);
        jobId = job.at("jobId").get<string>();
        if (job.contains("path") && job["path"].is_string()) {
            path = job["path"].get<string>();
        }
        if (job.contains("command") && job["command"].is_string()) {
            command = job["command"].get<string>();
        }
        if (job.contains("scanMode") && job["scanMode"].is_string()) {
            scanMode = job["scanMode"].get<string>();
        }
        if (job.contains("scannerPath") && job["scannerPath"].is_string()) {
            scannerPath = job["scannerPath"].get<string>();
        }
        if (job.contains("userPermission") && job["userPermission"].is_boolean()) {
            userPermission = job["userPermission"].get<bool>();
        }
    } catch (...) {
        reportError("", "Invalid job data received");
        return false;
    }

    if (scanMode == "quick_scan" && path.empty()) {
        const char* homeEnv = getenv("HOME");
        path = (homeEnv != nullptr && homeEnv[0] != '\0') ? string(homeEnv) : "/home";
    } else if (scanMode == "full_scan" && path.empty()) {
        path = "/";
    }

    // Validate backend-fetched jobs before executing
    if (fromBackend) {
        if (scanMode == "full_scan" && !userPermission) {
            rejectCommand(command, "Full scan requires user permission");
            reportError(jobId, "Full scan requires user permission");
            return false;
        }
        if (!validateCommand(command) || !isCommandAllowed(command) ||
            !validatePath(path) || !preventPathTraversal(path) ||
            (scanMode != "full_scan" && !validateScanScope(path))) {
            rejectCommand(command, "Backend job failed validation");
            reportError(jobId, "Backend job failed validation");
            return false;
        }
    }

    {
        lock_guard<mutex> lock(jobMutex);

        auto it = jobStore.find(jobId);
        if (it == jobStore.end()) {
            jobStore.emplace(
                jobId,
                JobRecord{jobId, command, path, scanMode, scannerPath, JobStatus::QUEUED}
            );
            it = jobStore.find(jobId);
        } else if (it->second.status != JobStatus::QUEUED) {
            return false;
        }

        if (scannerPath.empty()) {
            scannerPath = it->second.scannerPath;
        }
        if (scannerPath.empty()) {
            scannerPath = "./build/disklens_scanner";
        }
        activeJobId = jobId;
    }

    if (!initializeScanner(scannerPath)) {
        lock_guard<mutex> lock(jobMutex);
        jobStore[jobId].status = JobStatus::FAILED;
        activeJobId.clear();
        reportError(jobId, "Scanner initialization failed");
        reportCompleted(jobId, "failed");
        return false;
    }

    if (!startScan(jobId, path, scanMode)) {
        lock_guard<mutex> lock(jobMutex);
        jobStore[jobId].status = JobStatus::FAILED;
        activeJobId.clear();
        reportError(jobId, "Failed to start scan");
        reportCompleted(jobId, "failed");
        return false;
    }

    {
        lock_guard<mutex> lock(jobMutex);
        jobStore[jobId].status = JobStatus::RUNNING;
    }

    reportScanStarted(jobId);

    json okOut = {
        {"module", "job_manager"},
        {"action", "startJob"},
        {"status", "running"},
        {"jobId", jobId}
    };
    cout << okOut.dump() << endl;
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

    if (!pauseScan(jobId)) {
        reportError(jobId, "Failed to pause scan");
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
    if (!startScan(jobId, scanPath, scanMode)) {
        reportError(jobId, "Failed to resume scan");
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
        if (!stopScan(jobId)) {
            reportError(jobId, "Failed to stop scanner during cancel");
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

    reportCompleted(jobId, "cancelled");

    json okOut = {
        {"module", "job_manager"},
        {"action", "cancelJob"},
        {"status", "cancelled"},
        {"jobId", jobId}
    };
    cout << okOut.dump() << endl;
    return true;
}
