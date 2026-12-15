#include "../common/declarations.cpp"

#include <cassert>
#include <chrono>
#include <cstdlib>
#include <filesystem>
#include <fstream>
#include <iostream>
#include <string>
#include <thread>
#include <vector>
#include <nlohmann/json.hpp>

#ifdef _WIN32
#ifndef NOMINMAX
#define NOMINMAX
#endif
#ifndef WIN32_LEAN_AND_MEAN
#define WIN32_LEAN_AND_MEAN
#endif
#include <windows.h>
#endif

namespace fs = std::filesystem;

static std::string computeSha256Hint(const std::string&) {
    return "";
}

int main(int argc, char* argv[]) {
    if (argc < 3) {
        std::cerr << "Usage: test_portability <fake_scanner_exe> <sha256_hex>\n";
        return 2;
    }
    const std::string scannerExe = fs::absolute(fs::u8path(argv[1])).lexically_normal().string();
    const std::string scannerSha256 = argv[2];

    const fs::path tempHome = fs::absolute("build/test_portability_home");
    std::error_code ec;
    fs::remove_all(tempHome, ec);
    fs::create_directories(tempHome / "config", ec);
    fs::create_directories(tempHome / "data", ec);
    fs::create_directories(tempHome / "logs", ec);
    const fs::path allowedDir = tempHome / "scan root with spaces";
    const fs::path subScanDir = allowedDir / "sub dir";
    fs::create_directories(subScanDir, ec);

    // Configure AgentConfig via agent.json inside tempHome
    nlohmann::json cfg = {
        {"backendUrl", "https://localhost:3000"},
        {"heartbeatIntervalSeconds", 30},
        {"logDirectory", "logs"},
        {"scannerPath", scannerExe},
        {"scannerSha256", scannerSha256},
        {"allowedScanRoots", {allowedDir.string()}}
    };
    {
        std::ofstream out(tempHome / "config" / "agent.json", std::ios::trunc);
        out << cfg.dump(4) << '\n';
    }

    assert(disklens::agent::initialize((tempHome / "config" / "agent.json").string(),
                                       (tempHome / "data").string()));

    // 1. Test job_scheduler future vs invalid date (localtime_s on Windows)
    assert(!disklens::jobs::scheduleJob("sched-bad-date", "QUICK_SCAN", subScanDir.string(),
                                        "quick_scan", "2099-02-30 12:00:00"));
    assert(disklens::jobs::scheduleJob("sched-ok", "QUICK_SCAN", subScanDir.string(),
                                       "quick_scan", "2099-05-01 12:00:00"));

    // 2. Test system folder rejection (Windows case and '/' vs '\\', Linux /proc,/sys,/dev)
#ifdef _WIN32
    assert(!disklens::security::validateScanScope("c:/windows/system32", {allowedDir.string()}));
    assert(!disklens::security::validateScanScope("C:/Windows", {"C:/"}));
    assert(!disklens::security::validateScanScope("c:\\windows\\System32", {"c:\\"}));
    std::string fwdAllowed = subScanDir.string();
    for (char& c : fwdAllowed) {
        if (c == '\\') c = '/';
    }
    assert(disklens::security::validateScanScope(fwdAllowed, {allowedDir.string()}));
#else
    assert(!disklens::security::validateScanScope("/proc", {"/"}));
    assert(!disklens::security::validateScanScope("/sys", {"/"}));
    assert(!disklens::security::validateScanScope("/dev", {"/"}));
    assert(disklens::security::validateScanScope(subScanDir.string(), {allowedDir.string()}));
#endif

    // 3. Test hash check rejects mismatched executable
    assert(!disklens::security::verifyExecutable(
        scannerExe, "0000000000000000000000000000000000000000000000000000000000000000"));
    assert(disklens::security::verifyExecutable(scannerExe, scannerSha256));
    (void)computeSha256Hint;

    // 4. Test CreateProcessW + argument quoting (spaces, quotes, trailing backslash) + pipes
    const std::string trickyPath = "C:\\scan area\\my \"quoted\" folder\\sub dir\\";
    const std::string extraArg = "arg with spaces and \"quotes\"";
    assert(disklens::scanner::launchScanner(scannerExe, {trickyPath, extraArg}));

    std::string line;
    assert(disklens::scanner::receiveFromScanner(line, 3000));
    nlohmann::json startup = nlohmann::json::parse(line);
    assert(startup["event"] == "started");
    assert(startup["argc"] == 3);
    assert(startup["args"][0] == trickyPath);
    assert(startup["args"][1] == extraArg);

    assert(disklens::scanner::sendToScanner("PING_PIPE"));
    assert(disklens::scanner::receiveFromScanner(line, 3000));
    nlohmann::json echo = nlohmann::json::parse(line);
    assert(echo["event"] == "echo");
    assert(echo["line"] == "PING_PIPE");

    // 5. Test PeekNamedPipe timeout on hanging scanner (must NOT block forever)
    assert(disklens::scanner::sendToScanner("HANG"));
    const auto t0 = std::chrono::steady_clock::now();
    assert(!disklens::scanner::receiveFromScanner(line, 200));
    const auto elapsedMs = std::chrono::duration_cast<std::chrono::milliseconds>(
        std::chrono::steady_clock::now() - t0).count();
    assert(elapsedMs >= 150 && elapsedMs < 2000);
    assert(disklens::scanner::monitorScanner() == 1);
    assert(disklens::scanner::terminateScanner());
    assert(disklens::scanner::monitorScanner() == -1);

    // 6. Test crashed scanner handling (exits non-zero without deadlock)
    assert(disklens::scanner::launchScanner(scannerExe, {"CRASH"}));
    assert(!disklens::scanner::receiveFromScanner(line, 2000));
    // Give process a brief moment to finish exiting if needed, then verify monitorScanner() == -1
    int status = disklens::scanner::monitorScanner();
    if (status == 1) {
        std::this_thread::sleep_for(std::chrono::milliseconds(100));
        status = disklens::scanner::monitorScanner();
    }
    assert(status == -1);

    // 7. Verify scanner_bridge PROGRESS & RESULTS with no active scan fail cleanly,
    //    and succeed with real IPC data when a scanner process is running
    std::string bridgeResp;
    assert(disklens::scanner::exchangeScanData("INIT", scannerExe, bridgeResp));
    assert(!disklens::scanner::exchangeScanData("PROGRESS", "job-1", bridgeResp));
    assert(bridgeResp.find("NO_ACTIVE_SCAN") != std::string::npos);

    assert(disklens::scanner::launchScanner(scannerExe, {"job-1", ".", "quick_scan"}));
    assert(disklens::scanner::exchangeScanData("START", R"({"jobId":"job-1"})", bridgeResp));
    assert(disklens::scanner::exchangeScanData("PROGRESS", "job-1", bridgeResp));
    auto progJson = nlohmann::json::parse(bridgeResp);
    assert(progJson.value("status", "") == "ok");
    assert(progJson.value("progress", -1) == 55);
    assert(progJson.value("filesScanned", -1) == 120);

    assert(disklens::scanner::exchangeScanData("RESULTS", "job-1", bridgeResp));
    auto resJson = nlohmann::json::parse(bridgeResp);
    assert(resJson.value("status", "") == "ok");
    assert(resJson.contains("records") && resJson["records"].is_array() && resJson["records"].size() == 2);

    assert(disklens::scanner::exchangeScanData("STOP", "job-1", bridgeResp));
    assert(disklens::scanner::terminateScanner() || disklens::scanner::monitorScanner() == 0);

    std::cout << "All Phase 4 portability & pipe tests passed!" << std::endl;
    return 0;
}
