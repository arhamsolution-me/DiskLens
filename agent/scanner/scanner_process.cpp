#include "../common/declarations.cpp"

#include <iostream>
#include <string>
#include <vector>
#include <mutex>
#include <filesystem>
#include <chrono>
#include <thread>
#include <nlohmann/json.hpp>

#include <cerrno>
#include <fcntl.h>
#include <signal.h>
#include <sys/types.h>
#include <sys/wait.h>
#include <unistd.h>

namespace disklens::scanner {
namespace {

using namespace std;
using json = nlohmann::json;

struct ScannerProcessState {
    bool active = false;
    string executablePath;
    int lastExitCode = 0;
    pid_t pid = -1;
    int stdinWriteFd = -1;
    int stdoutReadFd = -1;
};

mutex processMutex;
ScannerProcessState processState;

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
        logger::logSecurityEvent("scanner_process: executablePath does not match AgentConfig::scannerPath");
        return false;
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

    // Verify executable integrity via Developer 3
    if (!security::verifyExecutable(cfg.scannerPath, cfg.scannerSha256)) {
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

    json okOut = {
        {"module", "scanner_process"},
        {"action", "launchScanner"},
        {"status", "launched"},
        {"executablePath", executablePath}
    };
    cout << okOut.dump() << endl;
    return true;
}

// Returns: 1 = running, 0 = exited cleanly, -1 = crashed / error / not running
int monitorScanner() {
    lock_guard<mutex> lock(processMutex);

    if (!processState.active) {
        return -1;
    }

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
}

bool terminateScanner() {
    lock_guard<mutex> lock(processMutex);

    if (!processState.active) {
        return false;
    }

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
    bool terminated = true;

    json okOut = {
        {"module", "scanner_process"},
        {"action", "terminateScanner"},
        {"status", terminated ? "terminated" : "error"}
    };
    cout << okOut.dump() << endl;
    return terminated;
}

}  // namespace disklens::scanner
