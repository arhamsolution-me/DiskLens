#include "../common/declarations.cpp"

#include <iostream>
#include <string>
#include <mutex>
#include <fstream>
#include <algorithm>
#include <cctype>
#include <chrono>
#include <nlohmann/json.hpp>

#ifdef _WIN32
#ifndef NOMINMAX
#define NOMINMAX
#endif
#ifndef WIN32_LEAN_AND_MEAN
#define WIN32_LEAN_AND_MEAN
#endif
#include <windows.h>
#else
#include <fcntl.h>
#include <poll.h>
#include <unistd.h>
#endif

namespace disklens::scanner {
namespace {

using namespace std;
using json = nlohmann::json;

struct BridgeState {
    bool initialized = false;
    bool running = false;
    bool paused = false;
    bool finished = false;
    int progressPercent = 0;
    long long filesScanned = 0;
    long long bytesScanned = 0;
    long long totalRecords = 0;
    long long offset = 0;
    bool hasMore = false;
    string activeJobId;
    string lastResultsJobId;
    string scannerTarget;
    string ipcPipePath;
    json results = json::array();
};

mutex bridgeMutex;
BridgeState bridgeState;

string extractJobId(const json& parsedPayload, const string& rawPayload) {
    if (parsedPayload.is_object() && parsedPayload.contains("jobId") &&
        parsedPayload["jobId"].is_string()) {
        return parsedPayload["jobId"].get<string>();
    }
    return rawPayload;
}

void applyScannerMessage(const json& msg) {
    if (!msg.is_object()) {
        return;
    }
    if (msg.contains("progress") && msg["progress"].is_number_integer()) {
        bridgeState.progressPercent = clamp(msg["progress"].get<int>(), 0, 100);
    }
    if (msg.contains("filesScanned") && msg["filesScanned"].is_number_integer()) {
        bridgeState.filesScanned = max(0LL, msg["filesScanned"].get<long long>());
    }
    if (msg.contains("bytesScanned") && msg["bytesScanned"].is_number_integer()) {
        bridgeState.bytesScanned = max(0LL, msg["bytesScanned"].get<long long>());
    }
    if (msg.contains("records") && msg["records"].is_array()) {
        bridgeState.results = msg["records"];
    }
    if (msg.contains("totalRecords") && msg["totalRecords"].is_number_integer()) {
        bridgeState.totalRecords = max(0LL, msg["totalRecords"].get<long long>());
    }
    if (msg.contains("offset") && msg["offset"].is_number_integer()) {
        bridgeState.offset = max(0LL, msg["offset"].get<long long>());
    }
    if (msg.contains("hasMore") && msg["hasMore"].is_boolean()) {
        bridgeState.hasMore = msg["hasMore"].get<bool>();
    }
    if (msg.contains("finished") && msg["finished"].is_boolean()) {
        bridgeState.finished = msg["finished"].get<bool>();
    }
}

bool pollScannerResponses(int timeoutMs, const string& expectedField, bool& outGotMatch, json& outError) {
    outGotMatch = false;
    const auto deadline = chrono::steady_clock::now() + chrono::milliseconds(timeoutMs);

    while (chrono::steady_clock::now() < deadline) {
        const auto remaining = chrono::duration_cast<chrono::milliseconds>(
            deadline - chrono::steady_clock::now()).count();
        if (remaining <= 0) {
            break;
        }
        string line;
        if (!receiveFromScanner(line, static_cast<int>(remaining))) {
            break;
        }
        if (line.empty()) {
            continue;
        }
        try {
            json msg = json::parse(line);
            if (!msg.is_object()) {
                continue;
            }
            if (msg.value("status", "") == "error") {
                outError = msg;
                return false;
            }
            applyScannerMessage(msg);
            if (!expectedField.empty() && msg.contains(expectedField)) {
                outGotMatch = true;
                return true;
            }
        } catch (...) {
        }
    }
    return true;
}

}  // namespace

bool exchangeScanData(const string& command,
                      const string& payload,
                      string& outResponse) {
    string cmd = command;
    transform(cmd.begin(), cmd.end(), cmd.begin(), [](unsigned char ch) {
        return static_cast<char>(toupper(ch));
    });

    if (cmd != "INIT" && cmd != "START" && cmd != "PAUSE" &&
        cmd != "RESUME" && cmd != "STOP" && cmd != "STOP_COLLECT" &&
        cmd != "PROGRESS" && cmd != "RESULTS" && cmd != "PING" &&
        cmd != "ATTACH_PIPE") {
        json errJson = {
            {"status", "error"},
            {"code", "DISALLOWED_COMMAND"},
            {"message", "Disallowed scanner bridge command"}
        };
        outResponse = errJson.dump();
        cerr << outResponse << endl;
        return false;
    }

    // Validate JSON payload if JSON text is supplied
    json parsedPayload = payload;
    if (!payload.empty() && payload.front() == '{') {
        try {
            parsedPayload = json::parse(payload);
        } catch (...) {
            json errJson = {
                {"status", "error"},
                {"code", "MALFORMED_JSON"},
                {"message", "Malformed JSON payload"}
            };
            outResponse = errJson.dump();
            cerr << outResponse << endl;
            return false;
        }
    }

    json requestFrame = {
        {"command", cmd},
        {"payload", parsedPayload}
    };
    string requestText = requestFrame.dump();

    lock_guard<mutex> lock(bridgeMutex);

    if (cmd == "ATTACH_PIPE") {
        if (payload.empty()) {
            outResponse = json({{"status", "error"}, {"message", "Empty IPC pipe path"}}).dump();
            return false;
        }
        bridgeState.ipcPipePath = payload;
        outResponse = json({{"status", "ok"}, {"command", "ATTACH_PIPE"}}).dump();
        return true;
    }

    // Write frame over IPC pipe if configured (with timeout)
    if (!bridgeState.ipcPipePath.empty()) {
        bool writeOk = false;
#ifdef _WIN32
        const string line = requestText + "\n";
        wstring pipePathW;
        int wideLen = ::MultiByteToWideChar(
            CP_UTF8, MB_ERR_INVALID_CHARS,
            bridgeState.ipcPipePath.data(),
            static_cast<int>(bridgeState.ipcPipePath.size()),
            nullptr, 0);
        if (wideLen > 0) {
            pipePathW.resize(static_cast<size_t>(wideLen));
            if (::MultiByteToWideChar(
                    CP_UTF8, MB_ERR_INVALID_CHARS,
                    bridgeState.ipcPipePath.data(),
                    static_cast<int>(bridgeState.ipcPipePath.size()),
                    pipePathW.data(), wideLen) == wideLen) {
                HANDLE hPipe = ::CreateFileW(
                    pipePathW.c_str(),
                    GENERIC_WRITE,
                    FILE_SHARE_READ | FILE_SHARE_WRITE,
                    nullptr,
                    OPEN_EXISTING,
                    FILE_ATTRIBUTE_NORMAL,
                    nullptr);
                if (hPipe == INVALID_HANDLE_VALUE && ::GetLastError() == ERROR_PIPE_BUSY) {
                    if (::WaitNamedPipeW(pipePathW.c_str(), 2000)) {
                        hPipe = ::CreateFileW(
                            pipePathW.c_str(),
                            GENERIC_WRITE,
                            FILE_SHARE_READ | FILE_SHARE_WRITE,
                            nullptr,
                            OPEN_EXISTING,
                            FILE_ATTRIBUTE_NORMAL,
                            nullptr);
                    }
                }
                if (hPipe != INVALID_HANDLE_VALUE) {
                    DWORD written = 0;
                    if (::WriteFile(hPipe, line.data(), static_cast<DWORD>(line.size()),
                                    &written, nullptr) &&
                        written == static_cast<DWORD>(line.size())) {
                        writeOk = true;
                    }
                    ::CloseHandle(hPipe);
                } else {
                    ofstream pipeOut(bridgeState.ipcPipePath, ios::app);
                    if (pipeOut.is_open()) {
                        pipeOut << line;
                        pipeOut.flush();
                        writeOk = pipeOut.good();
                    }
                }
            }
        }
#else
        int fd = ::open(bridgeState.ipcPipePath.c_str(), O_WRONLY | O_NONBLOCK);
        if (fd >= 0) {
            struct pollfd pfd{};
            pfd.fd = fd;
            pfd.events = POLLOUT;
            if (::poll(&pfd, 1, 2000) > 0 &&
                (pfd.revents & (POLLERR | POLLHUP | POLLNVAL)) == 0) {
                string line = requestText + "\n";
                ssize_t written = ::write(fd, line.data(), line.size());
                writeOk = (written == static_cast<ssize_t>(line.size()));
            }
            ::close(fd);
        } else {
            ofstream pipeOut(bridgeState.ipcPipePath, ios::app);
            if (pipeOut.is_open()) {
                pipeOut << requestText << "\n";
                pipeOut.flush();
                writeOk = pipeOut.good();
            }
        }
#endif

        if (!writeOk) {
            outResponse = json({
                {"status", "error"},
                {"code", "IPC_WRITE_FAILED"},
                {"message", "IPC pipe closed or timed out"}
            }).dump();
            cerr << outResponse << endl;
            return false;
        }
    }

    if (cmd == "INIT") {
        if (payload.empty()) {
            outResponse = json({{"status", "error"}, {"message", "Missing scanner engine path"}}).dump();
            return false;
        }
        bridgeState.initialized = true;
        bridgeState.scannerTarget = payload;
        bridgeState.running = false;
        bridgeState.paused = false;
        bridgeState.progressPercent = 0;
        bridgeState.totalRecords = 0;
        bridgeState.filesScanned = 0;
        bridgeState.bytesScanned = 0;
        bridgeState.finished = false;
        bridgeState.activeJobId.clear();
        bridgeState.lastResultsJobId.clear();
        bridgeState.results = json::array();
        outResponse = json({{"status", "ok"}, {"command", "INIT"}, {"initialized", true}}).dump();
        return true;
    }

    if (cmd == "PING") {
        outResponse = json({{"status", "ok"}, {"command", "PING"}, {"alive", true}}).dump();
        return true;
    }

    if (!bridgeState.initialized) {
        outResponse = json({
            {"status", "error"},
            {"code", "NOT_INITIALIZED"},
            {"message", "Scanner bridge not initialized"}
        }).dump();
        return false;
    }

    if (cmd == "START") {
        if (payload.empty()) {
            outResponse = json({{"status", "error"}, {"message", "Missing scan job payload"}}).dump();
            return false;
        }
        bridgeState.activeJobId = extractJobId(parsedPayload, payload);
        bridgeState.lastResultsJobId = bridgeState.activeJobId;
        bridgeState.running = true;
        bridgeState.paused = false;
        bridgeState.progressPercent = 0;
        bridgeState.totalRecords = 0;
        bridgeState.filesScanned = 0;
        bridgeState.bytesScanned = 0;
        bridgeState.finished = false;
        bridgeState.results = json::array();
        if (bridgeState.ipcPipePath.empty() && monitorScanner() == 1) {
            sendToScanner(requestText);
        }
        outResponse = json({{"status", "ok"}, {"command", "START"}, {"running", true}}).dump();
        return true;
    }

    if (cmd == "PAUSE") {
        if (!bridgeState.running || bridgeState.paused) {
            outResponse = json({{"status", "error"}, {"message", "No running scan to pause"}}).dump();
            return false;
        }
        bridgeState.paused = true;
        if (bridgeState.ipcPipePath.empty() && monitorScanner() == 1) {
            sendToScanner(requestText);
        }
        outResponse = json({{"status", "ok"}, {"command", "PAUSE"}, {"paused", true}}).dump();
        return true;
    }

    if (cmd == "RESUME") {
        if (!bridgeState.running || !bridgeState.paused) {
            outResponse = json({{"status", "error"}, {"message", "No paused scan to resume"}}).dump();
            return false;
        }
        bridgeState.paused = false;
        if (bridgeState.ipcPipePath.empty() && monitorScanner() == 1) {
            sendToScanner(requestText);
        }
        outResponse = json({{"status", "ok"}, {"command", "RESUME"}, {"running", true}}).dump();
        return true;
    }

    if (cmd == "STOP_COLLECT") {
        if (!bridgeState.running) {
            outResponse = json({{"status", "error"}, {"message", "No active scan to stop"}}).dump();
            return false;
        }
        const string effectiveJobId = bridgeState.activeJobId;
        bridgeState.lastResultsJobId = effectiveJobId;
        if (bridgeState.ipcPipePath.empty() && monitorScanner() == 1) {
            if (sendToScanner(requestText)) {
                bool gotMatch = false;
                json errMsg;
                pollScannerResponses(15000, "finished", gotMatch, errMsg);
            }
        }
        bridgeState.running = false;
        bridgeState.paused = false;
        bridgeState.finished = true;
        bridgeState.activeJobId.clear();
        outResponse = json({
            {"status", "ok"},
            {"command", "STOP_COLLECT"},
            {"jobId", effectiveJobId},
            {"filesScanned", bridgeState.filesScanned},
            {"bytesScanned", bridgeState.bytesScanned},
            {"totalRecords", bridgeState.totalRecords},
            {"finished", true}
        }).dump();
        return true;
    }

    if (cmd == "STOP") {
        if (!bridgeState.running) {
            outResponse = json({{"status", "error"}, {"message", "No active scan to stop"}}).dump();
            return false;
        }
        if (bridgeState.ipcPipePath.empty() && monitorScanner() == 1) {
            sendToScanner(requestText);
        }
        bridgeState.running = false;
        bridgeState.paused = false;
        bridgeState.activeJobId.clear();
        outResponse = json({{"status", "ok"}, {"command", "STOP"}, {"stopped", true}}).dump();
        return true;
    }

    if (cmd == "PROGRESS") {
        if (!bridgeState.running) {
            outResponse = json({
                {"status", "error"},
                {"code", "NO_ACTIVE_SCAN"},
                {"message", "No active scan to query progress"}
            }).dump();
            return false;
        }
        const string reqJobId = extractJobId(parsedPayload, payload);
        if (!reqJobId.empty() && !bridgeState.activeJobId.empty() &&
            reqJobId != bridgeState.activeJobId) {
            outResponse = json({
                {"status", "error"},
                {"code", "JOB_MISMATCH"},
                {"message", "Job ID does not match active scan"}
            }).dump();
            return false;
        }

        if (bridgeState.ipcPipePath.empty()) {
            const bool sent = (monitorScanner() == 1) && sendToScanner(requestText);
            if (!sent) {
                bool gotMatch = false;
                json errMsg;
                pollScannerResponses(50, "progress", gotMatch, errMsg);
                if (!errMsg.is_null()) {
                    outResponse = errMsg.dump();
                    return false;
                }
                if (!gotMatch) {
                    outResponse = json({
                        {"status", "error"},
                        {"code", "SCANNER_NOT_RUNNING"},
                        {"message", "Scanner process is not running"}
                    }).dump();
                    return false;
                }
            } else {
                bool gotMatch = false;
                json errMsg;
                if (!pollScannerResponses(500, "progress", gotMatch, errMsg)) {
                    outResponse = errMsg.dump();
                    return false;
                }
            }
        }

        outResponse = json({
            {"status", "ok"},
            {"command", "PROGRESS"},
            {"jobId", bridgeState.activeJobId},
            {"progress", bridgeState.progressPercent},
            {"totalRecords", bridgeState.totalRecords},
            {"filesScanned", bridgeState.filesScanned},
            {"bytesScanned", bridgeState.bytesScanned},
            {"finished", bridgeState.finished}
        }).dump();
        return true;
    }

    if (cmd == "RESULTS") {
        const string reqJobId = extractJobId(parsedPayload, payload);
        const string effectiveJobId = !reqJobId.empty() ? reqJobId : bridgeState.lastResultsJobId;
        if (effectiveJobId.empty() ||
            (effectiveJobId != bridgeState.activeJobId &&
             effectiveJobId != bridgeState.lastResultsJobId)) {
            outResponse = json({
                {"status", "error"},
                {"code", "NO_RESULTS_AVAILABLE"},
                {"message", "No scan results available for job"}
            }).dump();
            return false;
        }

        if (bridgeState.ipcPipePath.empty()) {
            const bool sent = (monitorScanner() == 1) && sendToScanner(requestText);
            bool gotMatch = false;
            json errMsg;
            if (!sent || !pollScannerResponses(30000, "records", gotMatch, errMsg) || !gotMatch) {
                logger::logError("Scanner result page unavailable");
                outResponse = errMsg.dump();
                return false;
            }
        }

        outResponse = json({
            {"status", "ok"},
            {"command", "RESULTS"},
            {"jobId", effectiveJobId},
            {"filesScanned", bridgeState.filesScanned},
            {"bytesScanned", bridgeState.bytesScanned},
            {"totalRecords", bridgeState.totalRecords},
            {"offset", bridgeState.offset},
            {"hasMore", bridgeState.hasMore},
            {"records", bridgeState.results}
        }).dump();
        return true;
    }

    return false;
}

}  // namespace disklens::scanner
