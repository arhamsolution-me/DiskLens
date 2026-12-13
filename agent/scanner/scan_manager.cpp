#include <iostream>
#include <string>
#include <vector>
#include <mutex>
#include <chrono>
#include <algorithm>
#include <nlohmann/json.hpp>

using namespace std;
using json = nlohmann::json;

// Developer 1 - Progress & Error Reporters
extern void reportProgress(const string& jobId, int progress);
extern void updateScanProgress(const string& jobId, int progress);
extern void reportScannerError(const string& jobId, const string& message);

// Developer 3 - Integrity Checker
extern bool verifyExecutable(const string& executablePath);

// Developer 4 - Scanner Process
extern bool launchScanner(const string& executablePath, const vector<string>& args);
extern int monitorScanner();
extern bool terminateScanner();

// Developer 4 - Scanner Bridge (sole Agent-to-Scanner communication channel)
extern bool exchangeScanData(const string& command,
                             const string& payload,
                             string& outResponse);

// Developer 4 - Result Reporter
extern bool reportResults(const string& jobId, const vector<string>& fileRecords);
extern bool reportCompleted(const string& jobId, const string& finalStatus);

struct ScanManagerState {
    bool initialized = false;
    bool scanActive = false;
    bool scanPaused = false;
    bool processLaunched = false;
    int lastProgress = 0;
    string executablePath;
    string currentJobId;
    string currentPath;
    string currentScanMode;
    chrono::steady_clock::time_point lastProgressPoll{};
};

static mutex scanManagerMutex;
static ScanManagerState scanState;

bool initializeScanner(const string& scannerExecutablePath) {
    if (scannerExecutablePath.empty() || !verifyExecutable(scannerExecutablePath)) {
        json errOut = {
            {"module", "scan_manager"},
            {"action", "initializeScanner"},
            {"status", "error"},
            {"message", "Scanner executable verification failed"}
        };
        cerr << errOut.dump() << endl;
        return false;
    }

    string bridgeResponse;
    if (!exchangeScanData("INIT", scannerExecutablePath, bridgeResponse)) {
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
    scanState.executablePath = scannerExecutablePath;
    scanState.lastProgress = 0;

    json okOut = {
        {"module", "scan_manager"},
        {"action", "initializeScanner"},
        {"status", "initialized"},
        {"executablePath", scannerExecutablePath}
    };
    cout << okOut.dump() << endl;
    return true;
}

bool startScan(const string& jobId,
               const string& path,
               const string& scanMode) {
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
    vector<string> args = {jobId, path, mode};
    if (!launchScanner(scanState.executablePath, args)) {
        reportScannerError(jobId, "Failed to launch Scanner Engine process");
        return false;
    }

    json startPayload = {
        {"jobId", jobId},
        {"path", path},
        {"scanMode", mode},
        {"skipPaths", json::array({"/proc", "/sys", "/dev"})}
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

int getProgress(const string& jobId) {
    if (jobId.empty()) {
        return -1;
    }

    string crashedJobId;
    string completedJobId;
    int progressToReturn = -1;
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
                            scanState.lastProgress = clamp(parsed["progress"].get<int>(), 0, 99);
                            scanState.lastProgressPoll = now;
                            shouldForwardProgress = true;
                        }
                    } catch (...) {
                    }
                }
            }
            progressToReturn = scanState.lastProgress;
        }
    }

    if (!crashedJobId.empty()) {
        reportScannerError(crashedJobId, "Scanner Engine crashed unexpectedly");
        reportCompleted(crashedJobId, "failed");
        return -1;
    }

    if (!completedJobId.empty()) {
        string resultsResp;
        vector<string> records;
        if (exchangeScanData("RESULTS", completedJobId, resultsResp)) {
            try {
                json parsed = json::parse(resultsResp);
                if (parsed.contains("records") && parsed["records"].is_array()) {
                    for (const auto& rec : parsed["records"]) {
                        records.push_back(rec.dump());
                    }
                }
            } catch (...) {
            }
        }
        updateScanProgress(completedJobId, 100);
        reportProgress(completedJobId, 100);
        reportResults(completedJobId, records);
        reportCompleted(completedJobId, "completed");
        string stopResp;
        exchangeScanData("STOP", completedJobId, stopResp);
        return 100;
    }

    if (shouldForwardProgress && progressToReturn >= 0) {
        updateScanProgress(jobId, progressToReturn);
        reportProgress(jobId, progressToReturn);
    }

    return progressToReturn;
}
