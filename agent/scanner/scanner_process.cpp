#include "../common/declarations.cpp"

#include <iostream>
#include <string>
#include <vector>
#include <mutex>
#include <filesystem>
#include <chrono>
#include <thread>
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
#include <cerrno>
#include <fcntl.h>
#include <poll.h>
#include <signal.h>
#include <sys/types.h>
#include <sys/wait.h>
#include <unistd.h>
#endif

namespace disklens::scanner {
namespace {

using namespace std;
using json = nlohmann::json;

#ifdef _WIN32

struct UniqueHandle {
    HANDLE handle = nullptr;

    UniqueHandle() = default;
    explicit UniqueHandle(HANDLE h) : handle(h) {}
    UniqueHandle(const UniqueHandle&) = delete;
    UniqueHandle& operator=(const UniqueHandle&) = delete;

    ~UniqueHandle() { reset(); }

    void reset(HANDLE h = nullptr) {
        if (handle != nullptr && handle != INVALID_HANDLE_VALUE) {
            ::CloseHandle(handle);
        }
        handle = h;
    }

    HANDLE release() {
        HANDLE h = handle;
        handle = nullptr;
        return h;
    }
};

struct ProcThreadAttrGuard {
    LPPROC_THREAD_ATTRIBUTE_LIST list = nullptr;

    ProcThreadAttrGuard() = default;
    ProcThreadAttrGuard(const ProcThreadAttrGuard&) = delete;
    ProcThreadAttrGuard& operator=(const ProcThreadAttrGuard&) = delete;

    ~ProcThreadAttrGuard() {
        if (list != nullptr) {
            ::DeleteProcThreadAttributeList(list);
            ::HeapFree(::GetProcessHeap(), 0, list);
        }
    }
};

bool utf8ToWide(const string& utf8, wstring& outWide) {
    outWide.clear();
    if (utf8.empty()) {
        return true;
    }
    int len = ::MultiByteToWideChar(CP_UTF8, MB_ERR_INVALID_CHARS,
                                    utf8.data(), static_cast<int>(utf8.size()),
                                    nullptr, 0);
    if (len <= 0) {
        return false;
    }
    outWide.resize(static_cast<size_t>(len));
    int written = ::MultiByteToWideChar(CP_UTF8, MB_ERR_INVALID_CHARS,
                                        utf8.data(), static_cast<int>(utf8.size()),
                                        outWide.data(), len);
    return written == len;
}

// Standard Windows CommandLineToArgvW / CRT quoting so arguments with spaces,
// quotes, or trailing backslashes cannot inject extra arguments.
wstring quoteWinArg(const wstring& arg) {
    wstring out;
    out.push_back(L'"');
    for (auto it = arg.begin(); it != arg.end(); ++it) {
        size_t numBackslashes = 0;
        while (it != arg.end() && *it == L'\\') {
            ++it;
            ++numBackslashes;
        }
        if (it == arg.end()) {
            out.append(numBackslashes * 2, L'\\');
            break;
        } else if (*it == L'"') {
            out.append(numBackslashes * 2 + 1, L'\\');
            out.push_back(L'"');
        } else {
            out.append(numBackslashes, L'\\');
            out.push_back(*it);
        }
    }
    out.push_back(L'"');
    return out;
}

#endif

struct ScannerProcessState {
    bool active = false;
    string executablePath;
    int lastExitCode = 0;
    string stdoutBuffer;
#ifdef _WIN32
    DWORD pid = 0;
    HANDLE hProcess = nullptr;
    HANDLE hStdinWrite = nullptr;
    HANDLE hStdoutRead = nullptr;
#else
    pid_t pid = -1;
    int stdinWriteFd = -1;
    int stdoutReadFd = -1;
#endif
};

mutex processMutex;
ScannerProcessState processState;

#ifdef _WIN32
void closeProcessHandlesLocked() {
    if (processState.hStdinWrite != nullptr) {
        ::CloseHandle(processState.hStdinWrite);
        processState.hStdinWrite = nullptr;
    }
    if (processState.hStdoutRead != nullptr) {
        ::CloseHandle(processState.hStdoutRead);
        processState.hStdoutRead = nullptr;
    }
    if (processState.hProcess != nullptr) {
        ::CloseHandle(processState.hProcess);
        processState.hProcess = nullptr;
    }
    processState.pid = 0;
    processState.active = false;
}
#endif

}  // namespace

bool launchScanner(const string& executablePath, const vector<string>& args) {
    if (executablePath.empty() || executablePath.find("..") != string::npos) {
        json errOut = {
            {"module", "scanner_process"},
            {"action", "launchScanner"},
            {"status", "error"},
            {"message", "Invalid executable path"}
        };
        cerr << errOut.dump() << endl;
        return false;
    }

    const AgentConfig cfg = agent::getConfig();
    if (cfg.scannerPath.empty() || cfg.scannerSha256.empty()) {
        logger::logError("scanner_process: scannerPath or scannerSha256 missing in AgentConfig");
        return false;
    }
    if (executablePath != cfg.scannerPath) {
        error_code cfgEc;
        bool allowedSibling = false;
        if (!filesystem::exists(cfg.scannerPath, cfgEc)) {
#ifdef _WIN32
            wchar_t exeBuf[MAX_PATH] = {0};
            if (GetModuleFileNameW(nullptr, exeBuf, MAX_PATH) > 0) {
                const auto candidate = filesystem::path(exeBuf).parent_path() / "disklens-scanner.exe";
                allowedSibling = (filesystem::path(executablePath).lexically_normal() == candidate.lexically_normal());
            }
#else
            error_code lec;
            const auto selfExe = filesystem::read_symlink("/proc/self/exe", lec);
            if (!lec) {
                const auto candidate = selfExe.parent_path() / "disklens-scanner";
                allowedSibling = (filesystem::path(executablePath).lexically_normal() == candidate.lexically_normal());
            }
#endif
        }
        if (!allowedSibling) {
            logger::logSecurityEvent("scanner_process: executablePath does not match AgentConfig::scannerPath");
            return false;
        }
    }

    error_code ec;
    if (!filesystem::exists(executablePath, ec) ||
        !filesystem::is_regular_file(executablePath, ec)) {
        json errOut = {
            {"module", "scanner_process"},
            {"action", "launchScanner"},
            {"status", "error"},
            {"message", "Scanner executable does not exist"}
        };
        cerr << errOut.dump() << endl;
        return false;
    }

    // Verify the resolved executable (including the sibling fallback) via Developer 3
    if (!security::verifyExecutable(executablePath, cfg.scannerSha256)) {
        json errOut = {
            {"module", "scanner_process"},
            {"action", "launchScanner"},
            {"status", "error"},
            {"message", "Executable integrity check failed"}
        };
        cerr << errOut.dump() << endl;
        return false;
    }

    lock_guard<mutex> lock(processMutex);
    if (processState.active) {
        json errOut = {
            {"module", "scanner_process"},
            {"action", "launchScanner"},
            {"status", "error"},
            {"message", "Scanner process is already running"}
        };
        cerr << errOut.dump() << endl;
        return false;
    }

#ifdef _WIN32
    const filesystem::path verifiedPath = filesystem::canonical(filesystem::u8path(executablePath), ec);
    if (ec || !filesystem::is_regular_file(verifiedPath, ec)) {
        logger::logSecurityEvent("scanner_process: failed to resolve verified scanner path");
        return false;
    }
    const wstring fullExePathW = verifiedPath.wstring();

    wstring cmdLine = quoteWinArg(fullExePathW);
    for (const auto& arg : args) {
        wstring wideArg;
        if (!utf8ToWide(arg, wideArg)) {
            logger::logError("scanner_process: invalid UTF-8 in scanner argument");
            return false;
        }
        cmdLine.push_back(L' ');
        cmdLine.append(quoteWinArg(wideArg));
    }

    SECURITY_ATTRIBUTES sa{};
    sa.nLength = sizeof(SECURITY_ATTRIBUTES);
    sa.lpSecurityDescriptor = nullptr;
    sa.bInheritHandle = TRUE;

    HANDLE rawStdinRead = nullptr;
    HANDLE rawStdinWrite = nullptr;
    if (!::CreatePipe(&rawStdinRead, &rawStdinWrite, &sa, 0)) {
        return false;
    }
    UniqueHandle stdinRead(rawStdinRead);
    UniqueHandle stdinWrite(rawStdinWrite);

    HANDLE rawStdoutRead = nullptr;
    HANDLE rawStdoutWrite = nullptr;
    if (!::CreatePipe(&rawStdoutRead, &rawStdoutWrite, &sa, 0)) {
        return false;
    }
    UniqueHandle stdoutRead(rawStdoutRead);
    UniqueHandle stdoutWrite(rawStdoutWrite);

    if (!::SetHandleInformation(stdinWrite.handle, HANDLE_FLAG_INHERIT, 0) ||
        !::SetHandleInformation(stdoutRead.handle, HANDLE_FLAG_INHERIT, 0)) {
        return false;
    }

    SIZE_T attrSize = 0;
    ::InitializeProcThreadAttributeList(nullptr, 1, 0, &attrSize);
    if (attrSize == 0) {
        return false;
    }

    ProcThreadAttrGuard attrGuard;
    attrGuard.list = static_cast<LPPROC_THREAD_ATTRIBUTE_LIST>(
        ::HeapAlloc(::GetProcessHeap(), HEAP_ZERO_MEMORY, attrSize));
    if (attrGuard.list == nullptr ||
        !::InitializeProcThreadAttributeList(attrGuard.list, 1, 0, &attrSize)) {
        return false;
    }

    HANDLE inheritHandles[2] = {stdinRead.handle, stdoutWrite.handle};
    if (!::UpdateProcThreadAttribute(
            attrGuard.list, 0, PROC_THREAD_ATTRIBUTE_HANDLE_LIST,
            inheritHandles, sizeof(inheritHandles), nullptr, nullptr)) {
        return false;
    }

    STARTUPINFOEXW si{};
    si.StartupInfo.cb = sizeof(STARTUPINFOEXW);
    si.StartupInfo.dwFlags = STARTF_USESTDHANDLES;
    si.StartupInfo.hStdInput = stdinRead.handle;
    si.StartupInfo.hStdOutput = stdoutWrite.handle;
    si.StartupInfo.hStdError = nullptr;
    si.lpAttributeList = attrGuard.list;

    PROCESS_INFORMATION pi{};
    if (!::CreateProcessW(
            fullExePathW.c_str(),
            cmdLine.data(),
            nullptr,
            nullptr,
            TRUE,
            CREATE_NO_WINDOW | EXTENDED_STARTUPINFO_PRESENT,
            nullptr,
            nullptr,
            &si.StartupInfo,
            &pi)) {
        logger::logError("scanner_process: CreateProcessW failed, error " +
                         to_string(::GetLastError()));
        return false;
    }

    UniqueHandle childProcess(pi.hProcess);
    UniqueHandle childThread(pi.hThread);

    processState.pid = pi.dwProcessId;
    processState.hProcess = childProcess.release();
    processState.hStdinWrite = stdinWrite.release();
    processState.hStdoutRead = stdoutRead.release();
    processState.active = true;
    processState.executablePath = executablePath;
    processState.lastExitCode = 0;
    processState.stdoutBuffer.clear();

    json okOut = {
        {"module", "scanner_process"},
        {"action", "launchScanner"},
        {"status", "launched"},
        {"executablePath", executablePath}
    };
    cout << okOut.dump() << endl;
    return true;
#else
    if (::access(executablePath.c_str(), X_OK) != 0) {
        return false;
    }

    int stdinPipe[2] = {-1, -1};
    int stdoutPipe[2] = {-1, -1};

    if (::pipe(stdinPipe) != 0) {
        return false;
    }
    if (::pipe(stdoutPipe) != 0) {
        ::close(stdinPipe[0]);
        ::close(stdinPipe[1]);
        return false;
    }

    ::fcntl(stdinPipe[1], F_SETFD, FD_CLOEXEC);
    ::fcntl(stdoutPipe[0], F_SETFD, FD_CLOEXEC);

    pid_t pid = ::fork();
    if (pid < 0) {
        ::close(stdinPipe[0]);
        ::close(stdinPipe[1]);
        ::close(stdoutPipe[0]);
        ::close(stdoutPipe[1]);
        return false;
    }

    if (pid == 0) {
        ::close(stdinPipe[1]);
        ::close(stdoutPipe[0]);

        if (::dup2(stdinPipe[0], STDIN_FILENO) < 0 ||
            ::dup2(stdoutPipe[1], STDOUT_FILENO) < 0) {
            ::_exit(126);
        }

        if (stdinPipe[0] != STDIN_FILENO) {
            ::close(stdinPipe[0]);
        }
        if (stdoutPipe[1] != STDOUT_FILENO) {
            ::close(stdoutPipe[1]);
        }

        vector<string> storage;
        storage.push_back(executablePath);
        for (const auto& arg : args) {
            storage.push_back(arg);
        }

        vector<char*> argv;
        for (auto& s : storage) {
            argv.push_back(&s[0]);
        }
        argv.push_back(nullptr);

        ::execv(executablePath.c_str(), argv.data());
        ::_exit(127);
    }

    ::close(stdinPipe[0]);
    ::close(stdoutPipe[1]);

    processState.pid = pid;
    processState.stdinWriteFd = stdinPipe[1];
    processState.stdoutReadFd = stdoutPipe[0];
    processState.active = true;
    processState.executablePath = executablePath;
    processState.lastExitCode = 0;
    processState.stdoutBuffer.clear();

    json okOut = {
        {"module", "scanner_process"},
        {"action", "launchScanner"},
        {"status", "launched"},
        {"executablePath", executablePath}
    };
    cout << okOut.dump() << endl;
    return true;
#endif
}

// Returns: 1 = running, 0 = exited cleanly, -1 = crashed / error / not running
int monitorScanner() {
    lock_guard<mutex> lock(processMutex);

    if (!processState.active) {
        return -1;
    }

#ifdef _WIN32
    if (processState.hProcess == nullptr) {
        closeProcessHandlesLocked();
        return -1;
    }

    const DWORD waitRes = ::WaitForSingleObject(processState.hProcess, 0);
    if (waitRes == WAIT_TIMEOUT) {
        return 1;
    }

    DWORD exitCode = 1;
    const bool gotExit = (waitRes == WAIT_OBJECT_0) &&
                         (::GetExitCodeProcess(processState.hProcess, &exitCode) != FALSE);
    closeProcessHandlesLocked();
    processState.stdoutBuffer.clear();

    if (gotExit && exitCode == 0) {
        processState.lastExitCode = 0;
        return 0;
    }

    processState.lastExitCode = gotExit ? static_cast<int>(exitCode) : -1;
    json errOut = {
        {"module", "scanner_process"},
        {"action", "monitorScanner"},
        {"status", "crashed"}
    };
    cerr << errOut.dump() << endl;
    return -1;
#else
    if (processState.pid <= 0) {
        if (processState.stdinWriteFd >= 0) { ::close(processState.stdinWriteFd); processState.stdinWriteFd = -1; }
        if (processState.stdoutReadFd >= 0) { ::close(processState.stdoutReadFd); processState.stdoutReadFd = -1; }
        processState.active = false;
        return -1;
    }

    int status = 0;
    pid_t result = ::waitpid(processState.pid, &status, WNOHANG);
    if (result == 0) {
        return 1;
    }

    if (processState.stdinWriteFd >= 0) { ::close(processState.stdinWriteFd); processState.stdinWriteFd = -1; }
    if (processState.stdoutReadFd >= 0) { ::close(processState.stdoutReadFd); processState.stdoutReadFd = -1; }

    processState.active = false;
    processState.pid = -1;
    processState.stdoutBuffer.clear();

    if (result < 0) {
        return -1;
    }

    if (WIFEXITED(status)) {
        processState.lastExitCode = WEXITSTATUS(status);
        return (processState.lastExitCode == 0) ? 0 : -1;
    }

    processState.lastExitCode = -1;
    json errOut = {
        {"module", "scanner_process"},
        {"action", "monitorScanner"},
        {"status", "crashed"}
    };
    cerr << errOut.dump() << endl;
    return -1;
#endif
}

bool terminateScanner() {
    lock_guard<mutex> lock(processMutex);

    if (!processState.active) {
        return false;
    }

#ifdef _WIN32
    if (processState.hProcess == nullptr) {
        closeProcessHandlesLocked();
        return false;
    }

    if (processState.hStdinWrite != nullptr) {
        ::CloseHandle(processState.hStdinWrite);
        processState.hStdinWrite = nullptr;
    }
    if (processState.hStdoutRead != nullptr) {
        ::CloseHandle(processState.hStdoutRead);
        processState.hStdoutRead = nullptr;
    }

    DWORD waitRes = ::WaitForSingleObject(processState.hProcess, 250);
    if (waitRes == WAIT_TIMEOUT) {
        ::TerminateProcess(processState.hProcess, 1);
        ::WaitForSingleObject(processState.hProcess, 2000);
    }

    closeProcessHandlesLocked();
    processState.stdoutBuffer.clear();

    json okOut = {
        {"module", "scanner_process"},
        {"action", "terminateScanner"},
        {"status", "terminated"}
    };
    cout << okOut.dump() << endl;
    return true;
#else
    if (processState.pid <= 0) {
        processState.active = false;
        return false;
    }

    if (processState.stdinWriteFd >= 0) { ::close(processState.stdinWriteFd); processState.stdinWriteFd = -1; }
    if (processState.stdoutReadFd >= 0) { ::close(processState.stdoutReadFd); processState.stdoutReadFd = -1; }

    if (::kill(processState.pid, SIGTERM) != 0 && errno != ESRCH) {
        return false;
    }

    int status = 0;
    bool reaped = false;
    for (int attempt = 0; attempt < 10; ++attempt) {
        pid_t waited = ::waitpid(processState.pid, &status, WNOHANG);
        if (waited == processState.pid || waited < 0) {
            reaped = true;
            break;
        }
        this_thread::sleep_for(chrono::milliseconds(50));
    }

    if (!reaped) {
        ::kill(processState.pid, SIGKILL);
        ::waitpid(processState.pid, &status, 0);
    }

    processState.active = false;
    processState.pid = -1;
    processState.stdoutBuffer.clear();
    bool terminated = true;

    json okOut = {
        {"module", "scanner_process"},
        {"action", "terminateScanner"},
        {"status", terminated ? "terminated" : "error"}
    };
    cout << okOut.dump() << endl;
    return terminated;
#endif
}

bool sendToScanner(const string& message) {
    lock_guard<mutex> lock(processMutex);
    if (!processState.active) {
        return false;
    }

    string line = message;
    if (line.empty() || line.back() != '\n') {
        line.push_back('\n');
    }

#ifdef _WIN32
    if (processState.hStdinWrite == nullptr) {
        return false;
    }
    size_t offset = 0;
    while (offset < line.size()) {
        DWORD written = 0;
        const DWORD chunk = static_cast<DWORD>(min<size_t>(line.size() - offset, 65536));
        if (!::WriteFile(processState.hStdinWrite, line.data() + offset, chunk, &written, nullptr) ||
            written == 0) {
            return false;
        }
        offset += written;
    }
    return true;
#else
    if (processState.stdinWriteFd < 0) {
        return false;
    }
    size_t offset = 0;
    while (offset < line.size()) {
        ssize_t written = ::write(processState.stdinWriteFd, line.data() + offset, line.size() - offset);
        if (written <= 0) {
            if (written < 0 && errno == EINTR) continue;
            return false;
        }
        offset += static_cast<size_t>(written);
    }
    return true;
#endif
}

bool receiveFromScanner(string& outMessage, int timeoutMs) {
    outMessage.clear();
    if (timeoutMs < 0) {
        timeoutMs = 0;
    }

    lock_guard<mutex> lock(processMutex);

    auto popBufferedLine = [&]() -> bool {
        const size_t pos = processState.stdoutBuffer.find('\n');
        if (pos == string::npos) {
            return false;
        }
        outMessage = processState.stdoutBuffer.substr(0, pos);
        if (!outMessage.empty() && outMessage.back() == '\r') {
            outMessage.pop_back();
        }
        processState.stdoutBuffer.erase(0, pos + 1);
        return true;
    };

    if (popBufferedLine()) {
        return true;
    }
    if (!processState.active) {
        return false;
    }

    constexpr size_t kMaxBufferBytes = 32ULL * 1024 * 1024;
    const auto deadline = chrono::steady_clock::now() + chrono::milliseconds(timeoutMs);

#ifdef _WIN32
    if (processState.hStdoutRead == nullptr) {
        return false;
    }

    char buf[65536];
    for (;;) {
        DWORD avail = 0;
        if (!::PeekNamedPipe(processState.hStdoutRead, nullptr, 0, nullptr, &avail, nullptr)) {
            if (!processState.stdoutBuffer.empty()) {
                outMessage = move(processState.stdoutBuffer);
                processState.stdoutBuffer.clear();
                return true;
            }
            return false;
        }

        if (avail > 0) {
            const DWORD toRead = static_cast<DWORD>(min<size_t>(avail, sizeof(buf)));
            DWORD bytesRead = 0;
            if (!::ReadFile(processState.hStdoutRead, buf, toRead, &bytesRead, nullptr) ||
                bytesRead == 0) {
                return false;
            }
            if (processState.stdoutBuffer.size() + bytesRead > kMaxBufferBytes) {
                processState.stdoutBuffer.clear();
                logger::logError("scanner_process: scanner output exceeded buffer limit");
                return false;
            }
            processState.stdoutBuffer.append(buf, bytesRead);
            if (popBufferedLine()) {
                return true;
            }
            continue;
        }

        if (processState.hProcess != nullptr &&
            ::WaitForSingleObject(processState.hProcess, 0) == WAIT_OBJECT_0) {
            DWORD postExitAvail = 0;
            if (::PeekNamedPipe(processState.hStdoutRead, nullptr, 0, nullptr, &postExitAvail, nullptr) &&
                postExitAvail > 0) {
                continue;
            }
            if (!processState.stdoutBuffer.empty()) {
                outMessage = move(processState.stdoutBuffer);
                processState.stdoutBuffer.clear();
                return true;
            }
            return false;
        }

        if (chrono::steady_clock::now() >= deadline) {
            return false;
        }
        ::Sleep(10);
    }
#else
    if (processState.stdoutReadFd < 0) {
        return false;
    }

    char buf[65536];
    for (;;) {
        const auto now = chrono::steady_clock::now();
        int remainingMs = static_cast<int>(
            chrono::duration_cast<chrono::milliseconds>(deadline - now).count());
        if (remainingMs < 0) {
            remainingMs = 0;
        }

        struct pollfd pfd{};
        pfd.fd = processState.stdoutReadFd;
        pfd.events = POLLIN;
        int rc = ::poll(&pfd, 1, remainingMs);
        if (rc < 0) {
            if (errno == EINTR) continue;
            return false;
        }
        if (rc == 0) {
            return false;
        }
        if ((pfd.revents & POLLIN) != 0) {
            ssize_t n = ::read(processState.stdoutReadFd, buf, sizeof(buf));
            if (n < 0) {
                if (errno == EINTR) continue;
                return false;
            }
            if (n == 0) {
                if (!processState.stdoutBuffer.empty()) {
                    outMessage = move(processState.stdoutBuffer);
                    processState.stdoutBuffer.clear();
                    return true;
                }
                return false;
            }
            if (processState.stdoutBuffer.size() + static_cast<size_t>(n) > kMaxBufferBytes) {
                processState.stdoutBuffer.clear();
                logger::logError("scanner_process: scanner output exceeded buffer limit");
                return false;
            }
            processState.stdoutBuffer.append(buf, static_cast<size_t>(n));
            if (popBufferedLine()) {
                return true;
            }
        } else if ((pfd.revents & (POLLHUP | POLLERR | POLLNVAL)) != 0) {
            if (!processState.stdoutBuffer.empty()) {
                outMessage = move(processState.stdoutBuffer);
                processState.stdoutBuffer.clear();
                return true;
            }
            return false;
        }
    }
#endif
}

}  // namespace disklens::scanner
