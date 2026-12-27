#include "../reporting/upload_queue.h"
#include "../common/declarations.cpp"

#include <iostream>
#include <string>
#include <vector>
#include <mutex>
#include <chrono>
#include <algorithm>
#include <cstdlib>
#include <filesystem>
#ifdef _WIN32
#ifndef WIN32_LEAN_AND_MEAN
#define WIN32_LEAN_AND_MEAN
#endif
#ifndef NOMINMAX
#define NOMINMAX
#endif
#include <windows.h>
#endif
#include <nlohmann/json.hpp>

namespace disklens::scanner {
namespace {

using namespace std;
using json = nlohmann::json;

struct ScanManagerState {
    bool initialized = false;
    bool scanActive = false;
    bool scanPaused = false;
    bool processLaunched = false;
    int lastProgress = 0;
    uint64_t lastFilesScanned = 0;
    uint64_t lastBytesScanned = 0;
    string executablePath;
    string currentJobId;
    string currentPath;
    string currentScanMode;
    chrono::steady_clock::time_point lastProgressPoll{};
};

mutex scanManagerMutex;
ScanManagerState scanState;

json defaultSkipPaths() {
    json skips = json::array();
#ifdef _WIN32
    for (const char* envName : {"SystemRoot", "ProgramFiles", "ProgramFiles(x86)", "ProgramW6432"}) {
        if (const char* val = std::getenv(envName)) {
            if (*val != '\0') {
                std::error_code ec;
                auto p = std::filesystem::u8path(val).lexically_normal();
                auto canon = std::filesystem::canonical(p, ec);
                skips.push_back((ec ? p : canon).u8string());
            }
        }
    }
#else
    skips = json::array({"/proc", "/sys", "/dev"});
#endif
    skips.push_back((std::filesystem::path(utility::getAppHome()) / "data").u8string());
    return skips;
}

bool streamAllResultsToBackend(const string& jobId, size_t& totalUploaded,
                                 uint64_t& filesScanned,
                                 uint64_t& bytesScanned, bool live = false) try {
    constexpr size_t kPageSize = 5000;
    size_t offset = uploads::queued(jobId);
    const size_t liveStart = offset;
    totalUploaded = offset;

    for (;;) {
        json req = {
            {"jobId", jobId},
            {"offset", offset},
            {"limit", kPageSize}
        };
        string resultsResp;
        if (!exchangeScanData("RESULTS", req.dump(), resultsResp)) {
            return false;
        }
        bool hasMore = false;
        size_t total = 0;
        vector<string> batch;
        try {
            json parsed = json::parse(resultsResp);
            if (parsed.value("status", "") != "ok") {
                return false;
            }
            if (parsed.contains("filesScanned") && parsed["filesScanned"].is_number_unsigned()) {
                filesScanned = parsed["filesScanned"].get<uint64_t>();
            }
            if (parsed.contains("bytesScanned") && parsed["bytesScanned"].is_number_unsigned()) {
                bytesScanned = parsed["bytesScanned"].get<uint64_t>();
            }
            if (parsed.contains("records") && parsed["records"].is_array()) {
                for (const auto& rec : parsed["records"]) {
                    batch.push_back(rec.dump());
                }
            }
            hasMore = parsed.at("hasMore").get<bool>();
            total = parsed.at("totalRecords").get<size_t>();
            if (!parsed.at("records").is_array() || parsed.at("offset") != offset ||
                parsed.at("jobId") != jobId || offset + batch.size() > total ||
                hasMore != (offset + batch.size() < total) || (batch.empty() && hasMore)) return false;
        } catch (...) {
            return false;
        }

        if (!batch.empty()) {
            if (!uploads::append(jobId, batch, offset)) return false;
            totalUploaded += batch.size();
            if (live && (totalUploaded >= 15000 + liveStart || total - totalUploaded < kPageSize)) return true;
        }
        if (!hasMore) return true;
        offset += batch.size();
    }
} catch (const exception&) {
    logger::logError("Cannot persist scanner page");
    return false;
}

}  // namespace

bool initializeScanner(const string& scannerExecutablePath) {
    const AgentConfig cfg = agent::getConfig();
    if (scannerExecutablePath.empty() || cfg.scannerPath.empty() || cfg.scannerSha256.empty()) {
        logger::logError("scan_manager: scannerPath or scannerSha256 missing in AgentConfig");
        cerr << json({
            {"module", "scan_manager"},
            {"action", "initializeScanner"},
            {"status", "error"},
            {"message", "Scanner path or expected SHA-256 missing in AgentConfig"}
        }).dump() << endl;
        return false;
    }
    if (scannerExecutablePath != cfg.scannerPath) {
        logger::logSecurityEvent("scan_manager: scannerExecutablePath does not match AgentConfig::scannerPath");
        return false;
    }
    string resolvedPath = cfg.scannerPath;
    if (!security::verifyExecutable(resolvedPath, cfg.scannerSha256)) {
        // If configured scannerPath is missing (e.g. agent folder was moved),
        // try disklens-scanner in the same directory as the running agent executable.
        error_code ec;
        if (!filesystem::exists(resolvedPath, ec)) {
            filesystem::path exeDir;
#ifdef _WIN32
            wchar_t buf[MAX_PATH] = {0};
            if (GetModuleFileNameW(nullptr, buf, MAX_PATH) > 0) {
                exeDir = filesystem::path(buf).parent_path();
            }
            const filesystem::path candidate = exeDir / "disklens-scanner.exe";
#else
            error_code lec;
            const auto selfExe = filesystem::read_symlink("/proc/self/exe", lec);
            const filesystem::path candidate = (!lec ? selfExe.parent_path() : filesystem::current_path()) / "disklens-scanner";
#endif
            if (!candidate.empty() && filesystem::exists(candidate, ec) &&
                security::verifyExecutable(candidate.string(), cfg.scannerSha256)) {
                resolvedPath = candidate.string();
                logger::logInfo("scan_manager: using sibling scanner executable: " + resolvedPath);
            } else {
                json errOut = {
                    {"module", "scan_manager"},
                    {"action", "initializeScanner"},
                    {"status", "error"},
                    {"message", "Scanner executable verification failed"}
                };
                cerr << errOut.dump() << endl;
                return false;
            }
        } else {
            json errOut = {
                {"module", "scan_manager"},
                {"action", "initializeScanner"},
                {"status", "error"},
                {"message", "Scanner executable verification failed"}
            };
            cerr << errOut.dump() << endl;
            return false;
        }
    }

    string bridgeResponse;
    if (!exchangeScanData("INIT", resolvedPath, bridgeResponse)) {
        return false;
    }

    try {
        json parsed = json::parse(bridgeResponse);
        if (parsed.value("status", "") != "ok") {
            return false;
        }
    } catch (...) {
        return false;
    }

    lock_guard<mutex> lock(scanManagerMutex);
    scanState.initialized = true;
    scanState.executablePath = resolvedPath;
    scanState.lastProgress = 0;

    json okOut = {
        {"module", "scan_manager"},
        {"action", "initializeScanner"},
        {"status", "initialized"},
        {"executablePath", resolvedPath}
    };
    cout << okOut.dump() << endl;
    return true;
}

bool startScan(const string& jobId,
               const string& path,
               const string& scanMode,
               bool includeHidden,
               bool hashDuplicates,
               bool ignorePackages) {
    if (jobId.empty() || path.empty()) {
        return false;
    }

    lock_guard<mutex> lock(scanManagerMutex);

    // Resume an already paused scan for the same job
    if (scanState.scanActive && scanState.scanPaused && scanState.currentJobId == jobId) {
        string resp;
        if (!exchangeScanData("RESUME", jobId, resp)) {
            return false;
        }
        try {
            json parsed = json::parse(resp);
            if (parsed.value("status", "") != "ok") {
                return false;
            }
        } catch (...) {
            return false;
        }
        scanState.scanPaused = false;
        cout << json({{"module", "scan_manager"}, {"action", "startScan"}, {"status", "resumed"}, {"jobId", jobId}}).dump() << endl;
        return true;
    }

    if (!scanState.initialized || scanState.scanActive) {
        return false;
    }

    string mode = scanMode.empty() ? "quick_scan" : scanMode;
    vector<string> args = {"--scanner-worker", jobId, path, mode};
    if (!launchScanner(scanState.executablePath, args)) {
        reporting::reportScannerError(jobId, "Failed to launch Scanner Engine process", "");
        return false;
    }

    json startPayload = {
        {"jobId", jobId},
        {"path", path},
        {"scanMode", mode},
        {"includeHidden", includeHidden},
        {"hashDuplicates", hashDuplicates},
        {"ignorePackages", ignorePackages},
        {"streamResults", true},
        {"skipPaths", defaultSkipPaths()}
    };

    if (mode == "quick_scan") {
        startPayload["targetFolders"] = json::array({"Downloads", "Documents", "Desktop", "Pictures", "Videos"});
    } else if (mode == "full_scan") {
        startPayload["fullSystemScan"] = true;
    }

    string bridgeResponse;
    if (!exchangeScanData("START", startPayload.dump(), bridgeResponse)) {
        terminateScanner();
        return false;
    }

    try {
        json parsed = json::parse(bridgeResponse);
        if (parsed.value("status", "") != "ok") {
            terminateScanner();
            return false;
        }
    } catch (...) {
        terminateScanner();
        return false;
    }

    scanState.scanActive = true;
    scanState.scanPaused = false;
    scanState.processLaunched = true;
    scanState.currentJobId = jobId;
    scanState.currentPath = path;
    scanState.currentScanMode = mode;
    scanState.lastProgress = 0;
    scanState.lastFilesScanned = 0;
    scanState.lastBytesScanned = 0;
    scanState.lastProgressPoll = chrono::steady_clock::now();

    cout << json({{"module", "scan_manager"}, {"action", "startScan"}, {"status", "started"}, {"jobId", jobId}}).dump() << endl;
    return true;
}

bool pauseScan(const string& jobId) {
    if (jobId.empty()) {
        return false;
    }

    lock_guard<mutex> lock(scanManagerMutex);
    if (!scanState.scanActive || scanState.scanPaused || scanState.currentJobId != jobId) {
        return false;
    }

    string resp;
    if (!exchangeScanData("PAUSE", jobId, resp)) {
        return false;
    }

    try {
        json parsed = json::parse(resp);
        if (parsed.value("status", "") != "ok") {
            return false;
        }
    } catch (...) {
        return false;
    }

    scanState.scanPaused = true;
    cout << json({{"module", "scan_manager"}, {"action", "pauseScan"}, {"status", "paused"}, {"jobId", jobId}}).dump() << endl;
    return true;
}

bool stopScan(const string& jobId) {
    if (jobId.empty()) {
        return false;
    }

    lock_guard<mutex> lock(scanManagerMutex);
    if (!scanState.scanActive || scanState.currentJobId != jobId) {
        return false;
    }

    string resp;
    bool bridgeStopped = exchangeScanData("STOP", jobId, resp);

    bool procStopped = true;
    if (scanState.processLaunched) {
        procStopped = terminateScanner();
    }

    if (!bridgeStopped && !procStopped) {
        return false;
    }

    scanState.scanActive = false;
    scanState.scanPaused = false;
    scanState.processLaunched = false;
    scanState.currentJobId.clear();
    scanState.currentPath.clear();
    scanState.currentScanMode.clear();

    cout << json({{"module", "scan_manager"}, {"action", "stopScan"}, {"status", "stopped"}, {"jobId", jobId}}).dump() << endl;
    return true;
}

bool stopAndCollectResults(const string& jobId) {
    if (jobId.empty()) {
        return false;
    }

    uint64_t filesScanned = 0;
    uint64_t bytesScanned = 0;
    int lastPct = 0;
    bool shouldStopProcess = false;

    {
        lock_guard<mutex> lock(scanManagerMutex);
        if (!scanState.scanActive || scanState.currentJobId != jobId) {
            return false;
        }
        filesScanned = scanState.lastFilesScanned;
        bytesScanned = scanState.lastBytesScanned;
        lastPct = scanState.lastProgress;
        shouldStopProcess = scanState.processLaunched;

        string resp;
        if (exchangeScanData("STOP_COLLECT", jobId, resp)) {
            try {
                json parsed = json::parse(resp);
                if (parsed.contains("filesScanned") && parsed["filesScanned"].is_number_unsigned()) {
                    filesScanned = parsed["filesScanned"].get<uint64_t>();
                }
                if (parsed.contains("bytesScanned") && parsed["bytesScanned"].is_number_unsigned()) {
                    bytesScanned = parsed["bytesScanned"].get<uint64_t>();
                }
            } catch (...) {
            }
        }
    }

    size_t uploaded = 0;
    const bool saved = streamAllResultsToBackend(jobId, uploaded, filesScanned, bytesScanned);

    {
        lock_guard<mutex> lock(scanManagerMutex);
        string stopResp;
        exchangeScanData("STOP", jobId, stopResp);
        if (shouldStopProcess) {
            terminateScanner();
        }
        scanState.scanActive = false;
        scanState.scanPaused = false;
        scanState.processLaunched = false;
        scanState.currentJobId.clear();
        scanState.currentPath.clear();
        scanState.currentScanMode.clear();
    }

    ScanProgress progressUpdate;
    progressUpdate.jobId = jobId;
    progressUpdate.filesScanned = filesScanned;
    progressUpdate.bytesScanned = bytesScanned;
    progressUpdate.percent = clamp(lastPct, 0, 99);
    reporting::updateScanProgress(progressUpdate);
    reporting::reportProgress("");
    if (!saved || !uploads::pump(jobId, filesScanned, bytesScanned, "cancelled")) return false;
    cout << "[SCAN] Stopped by user - uploaded " << uploaded
         << " partial file record(s) for job " << jobId << endl;
    return true;
}

int getProgress(const string& jobId) {
    if (jobId.empty()) {
        return -1;
    }

    string crashedJobId;
    string completedJobId;
    bool shouldStopProcess = false;
    int progressToReturn = -1;
    size_t ready = 0;
    uint64_t filesScanned = 0;
    uint64_t bytesScanned = 0;
    bool shouldForwardProgress = false;

    {
        lock_guard<mutex> lock(scanManagerMutex);
        if (!scanState.scanActive || scanState.currentJobId != jobId) {
            return -1;
        }

        if (scanState.processLaunched) {
            int procStatus = monitorScanner();
            if (procStatus < 0) {
                crashedJobId = scanState.currentJobId;
                scanState.scanActive = false;
                scanState.scanPaused = false;
                scanState.processLaunched = false;
                scanState.currentJobId.clear();
                progressToReturn = -1;
            } else if (procStatus == 0) {
                scanState.lastProgress = 100;
                completedJobId = scanState.currentJobId;
                scanState.scanActive = false;
                scanState.scanPaused = false;
                scanState.processLaunched = false;
                scanState.currentJobId.clear();
                progressToReturn = 100;
            }
        }

        if (crashedJobId.empty() && completedJobId.empty()) {
            auto now = chrono::steady_clock::now();
            auto elapsedMs = chrono::duration_cast<chrono::milliseconds>(
                                 now - scanState.lastProgressPoll)
                                 .count();

            // Forward progress periodically (every >= 250ms), not per file
            if (elapsedMs >= 250 || scanState.lastProgress == 0) {
                string resp;
                if (exchangeScanData("PROGRESS", jobId, resp)) {
                    try {
                        json parsed = json::parse(resp);
                        if (parsed.value("status", "") == "ok" && parsed.contains("progress")) {
                            ready = parsed.value("totalRecords",size_t{0});
                            const int reportedPct = parsed["progress"].get<int>();
                            if (parsed.contains("filesScanned") && parsed["filesScanned"].is_number_unsigned()) {
                                scanState.lastFilesScanned = parsed["filesScanned"].get<uint64_t>();
                            }
                            if (parsed.contains("bytesScanned") && parsed["bytesScanned"].is_number_unsigned()) {
                                scanState.lastBytesScanned = parsed["bytesScanned"].get<uint64_t>();
                            }
                            if (parsed.value("finished", false)) {
                                scanState.lastProgress = 100;
                                completedJobId = scanState.currentJobId;
                                shouldStopProcess = scanState.processLaunched;
                                scanState.scanActive = false;
                                scanState.scanPaused = false;
                                scanState.processLaunched = false;
                                scanState.currentJobId.clear();
                                progressToReturn = 100;
                            } else {
                                scanState.lastProgress = clamp(reportedPct, 0, 99);
                                scanState.lastProgressPoll = now;
                                shouldForwardProgress = true;
                            }
                        }
                    } catch (...) {
                    }
                }
            }
            if (completedJobId.empty()) {
                progressToReturn = scanState.lastProgress;
            }
            filesScanned = scanState.lastFilesScanned;
            bytesScanned = scanState.lastBytesScanned;
        }
    }

    if (!crashedJobId.empty()) {
        reporting::reportScannerError(crashedJobId, "Scanner Engine crashed unexpectedly", "");
        reporting::reportCompleted(crashedJobId, "failed");
        return -1;
    }

    if (!completedJobId.empty()) {
        size_t uploaded = 0;
        const bool sent = streamAllResultsToBackend(completedJobId, uploaded, filesScanned, bytesScanned);
        string stopResp;
        exchangeScanData("STOP", completedJobId, stopResp);
        if (shouldStopProcess) {
            terminateScanner();
        }
        if (!sent) {
            reporting::reportError(completedJobId, "Result upload failed after " + to_string(uploaded) + " confirmed records", "");
            reporting::reportCompleted(completedJobId, "failed");
            return -1;
        }
        try {
            if (uploads::pump(completedJobId, filesScanned, bytesScanned, "completed")) return 100;
            logger::logWarning("Upload pending; retrying from local queue");
        } catch (const exception& e) {
            logger::logError(e.what());
            reporting::reportCompleted(completedJobId,"failed");
        }
        return -1;
    }

    if (shouldForwardProgress && progressToReturn >= 0) {
        ScanProgress progressUpdate;
        progressUpdate.jobId = jobId;
        progressUpdate.filesScanned = filesScanned;
        progressUpdate.bytesScanned = bytesScanned;
        progressUpdate.percent = progressToReturn;
        if (ready >= 5000 && ready >= uploads::queued(jobId)+5000) {
            size_t buffered = 0;
            if (streamAllResultsToBackend(jobId,buffered,filesScanned,bytesScanned,true))
                uploads::pump(jobId,filesScanned,bytesScanned);
        }
        reporting::updateScanProgress(progressUpdate);
        reporting::reportProgress("");
    }

    return progressToReturn;
}

}  // namespace disklens::scanner
