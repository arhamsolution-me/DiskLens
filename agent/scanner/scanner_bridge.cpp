#include "../common/declarations.cpp"

#include <iostream>
#include <string>
#include <mutex>
#include <fstream>
#include <algorithm>
#include <cctype>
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
    int progressPercent = 0;
    string activeJobId;
    string scannerTarget;
    string ipcPipePath;
};

mutex bridgeMutex;
BridgeState bridgeState;

}  // namespace

bool exchangeScanData(const string& command,
                      const string& payload,
                      string& outResponse) {
    string cmd = command;
    transform(cmd.begin(), cmd.end(), cmd.begin(), [](unsigned char ch) {
        return static_cast<char>(toupper(ch));
    });

    if (cmd != "INIT" && cmd != "START" && cmd != "PAUSE" &&
        cmd != "RESUME" && cmd != "STOP" && cmd != "PROGRESS" &&
        cmd != "RESULTS" && cmd != "PING" && cmd != "ATTACH_PIPE") {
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
        bridgeState.activeJobId = parsedPayload.is_object() && parsedPayload.contains("jobId")
                                      ? parsedPayload["jobId"].get<string>()
                                      : payload;
        bridgeState.running = true;
        bridgeState.paused = false;
        bridgeState.progressPercent = 0;
        outResponse = json({{"status", "ok"}, {"command", "START"}, {"running", true}}).dump();
        return true;
    }

    if (cmd == "PAUSE") {
        if (!bridgeState.running || bridgeState.paused) {
            outResponse = json({{"status", "error"}, {"message", "No running scan to pause"}}).dump();
            return false;
        }
        bridgeState.paused = true;
        outResponse = json({{"status", "ok"}, {"command", "PAUSE"}, {"paused", true}}).dump();
        return true;
    }

    if (cmd == "RESUME") {
        if (!bridgeState.running || !bridgeState.paused) {
            outResponse = json({{"status", "error"}, {"message", "No paused scan to resume"}}).dump();
            return false;
        }
        bridgeState.paused = false;
        outResponse = json({{"status", "ok"}, {"command", "RESUME"}, {"running", true}}).dump();
        return true;
    }

    if (cmd == "STOP") {
        if (!bridgeState.running) {
            outResponse = json({{"status", "error"}, {"message", "No active scan to stop"}}).dump();
            return false;
        }
        bridgeState.running = false;
        bridgeState.paused = false;
        bridgeState.activeJobId.clear();
        outResponse = json({{"status", "ok"}, {"command", "STOP"}, {"stopped", true}}).dump();
        return true;
    }

    if (cmd == "PROGRESS") {
        logger::logWarning("scanner_bridge: PROGRESS not implemented");
        outResponse = json({
            {"status", "error"},
            {"code", "NOT_IMPLEMENTED"},
            {"message", "not implemented"}
        }).dump();
        return false;
    }

    if (cmd == "RESULTS") {
        logger::logWarning("scanner_bridge: RESULTS not implemented");
        outResponse = json({
            {"status", "error"},
            {"code", "NOT_IMPLEMENTED"},
            {"message", "not implemented"}
        }).dump();
        return false;
    }

    return false;
}

}  // namespace disklens::scanner
