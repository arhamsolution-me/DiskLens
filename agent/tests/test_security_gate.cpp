#include "../common/declarations.cpp"

#include <cassert>
#include <cstdlib>
#include <filesystem>
#include <fstream>
#include <iostream>
#include <nlohmann/json.hpp>
#include <string>

namespace fs = std::filesystem;
using namespace disklens;

static void setEnvVar(const char* name, const std::string& value) {
#ifdef _WIN32
    _putenv_s(name, value.c_str());
#else
    setenv(name, value.c_str(), 1);
#endif
}

namespace disklens::mock {
void setResponse(int status, const std::string& body);
void reset();
std::string lastPath();
std::string lastBody();
}

static void writeConfig(const fs::path& cfgPath,
                        const std::string& scannerPath,
                        const std::string& scannerSha256,
                        const std::vector<std::string>& allowedRoots) {
    nlohmann::json cfg = {
        {"backendUrl", "https://localhost:3000"},
        {"heartbeatIntervalSeconds", 30},
        {"logDirectory", "logs"},
        {"scannerPath", scannerPath},
        {"scannerSha256", scannerSha256},
        {"allowedScanRoots", allowedRoots}
    };
    std::ofstream out(cfgPath, std::ios::trunc);
    out << cfg.dump(4) << '\n';
}

int main() {
    mock::reset();

    const fs::path base = fs::absolute("build/test_security_gate");
    std::error_code ec;
    fs::remove_all(base, ec);
    fs::create_directories(base / "config", ec);
    fs::create_directories(base / "data", ec);
    fs::create_directories(base / "logs", ec);
    setEnvVar("DISKLENS_HOME", base.string());
    const fs::path scanRoot = base / "allowed";
    const fs::path scanSub = scanRoot / "folder";
    const fs::path outsideDir = base / "outside";
    fs::create_directories(scanSub, ec);
    fs::create_directories(outsideDir, ec);

    const fs::path dummyExe = base / "dummy_scanner.bin";
    {
        std::ofstream out(dummyExe, std::ios::binary);
        out << "dummy binary content\n";
    }
#ifndef _WIN32
    fs::permissions(dummyExe,
                    fs::perms::owner_read | fs::perms::owner_write | fs::perms::owner_exec,
                    fs::perm_options::replace, ec);
#endif

    const std::string cfgPath = (base / "config" / "agent.json").string();
    const std::string dataDir = (base / "data").string();
    const std::string validSha =
        "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

    // 1. Missing scannerPath -> createJob, startJob, initializeScanner, launchScanner refuse
    writeConfig(cfgPath, "", validSha, {scanRoot.string()});
    assert(agent::initialize(cfgPath, dataDir));
    assert(!jobs::createJob(nlohmann::json({
        {"jobId", "job-missing-path"},
        {"command", "QUICK_SCAN"},
        {"scanMode", "quick_scan"},
        {"path", scanSub.string()}
    }).dump()));
    assert(!jobs::startJob());
    assert(!scanner::initializeScanner(dummyExe.string()));
    assert(!scanner::launchScanner(dummyExe.string(), {}));

    // 2. Missing scannerSha256 -> refused
    writeConfig(cfgPath, dummyExe.string(), "", {scanRoot.string()});
    assert(agent::initialize(cfgPath, dataDir));
    assert(!jobs::createJob(nlohmann::json({
        {"jobId", "job-missing-sha"},
        {"command", "QUICK_SCAN"},
        {"scanMode", "quick_scan"},
        {"path", scanSub.string()}
    }).dump()));
    assert(!jobs::startJob());
    assert(!scanner::initializeScanner(dummyExe.string()));
    assert(!scanner::launchScanner(dummyExe.string(), {}));

    // 3. Wrong scannerSha256 -> verifyExecutable, initializeScanner, launchScanner refuse
    writeConfig(cfgPath, dummyExe.string(), validSha, {scanRoot.string()});
    assert(agent::initialize(cfgPath, dataDir));
    assert(!security::verifyExecutable(dummyExe.string(), validSha));
    assert(!scanner::initializeScanner(dummyExe.string()));
    assert(!scanner::launchScanner(dummyExe.string(), {}));

    // 4. Missing allowedScanRoots -> refused (never defaults to '/' or drive)
    writeConfig(cfgPath, dummyExe.string(), validSha, {});
    assert(agent::initialize(cfgPath, dataDir));
    assert(!security::validateScanScope(scanSub.string(), {}));
    assert(!jobs::createJob(nlohmann::json({
        {"jobId", "job-missing-roots"},
        {"command", "QUICK_SCAN"},
        {"scanMode", "quick_scan"},
        {"path", scanSub.string()}
    }).dump()));
    assert(!jobs::startJob());

    // 5. Path outside allowedScanRoots -> refused
    writeConfig(cfgPath, dummyExe.string(), validSha, {scanRoot.string()});
    assert(agent::initialize(cfgPath, dataDir));
    assert(!security::validateScanScope(outsideDir.string(), {scanRoot.string()}));
    assert(!jobs::createJob(nlohmann::json({
        {"jobId", "job-outside-root"},
        {"command", "CUSTOM_SCAN"},
        {"scanMode", "custom_scan"},
        {"path", outsideDir.string()}
    }).dump()));

    // 6. "scan" command allowed only via mapping for known modes; unknown modes rejected;
    //    "scan" itself is NOT in command_validator allow-list
    assert(!security::isCommandAllowed("scan"));
    assert(!security::validateCommand("scan"));
    assert(!jobs::createJob(nlohmann::json({
        {"jobId", "job-bad-mode"},
        {"command", "scan"},
        {"scanMode", "unknown_mode"},
        {"path", scanSub.string()}
    }).dump()));
    assert(jobs::createJob(nlohmann::json({
        {"jobId", "job-mapped-quick"},
        {"command", "scan"},
        {"scanMode", "quick_scan"},
        {"path", scanSub.string()}
    }).dump()));
    // Clean queue item and verify startJob fails because dummyExe hash doesn't match validSha
    assert(jobs::startJob() == false);

    // 7. Non-2xx from backend get("/api/agents/jobs/next") fails cleanly
    mock::setResponse(500, R"({"jobId":"job-from-500","command":"QUICK_SCAN","scanMode":"quick_scan"})");
    assert(!jobs::startJob());
    mock::reset();

    // 7b. Backend-fetched job failing validation reports terminal "failed" so DB claim isn't stuck
    {
        std::string escapedOutside;
        for (char ch : outsideDir.string()) {
            if (ch == '\\') escapedOutside += "\\\\";
            else escapedOutside.push_back(ch);
        }
        mock::setResponse(200, std::string(R"({"jobId":"job-bad-backend","command":"scan","scanMode":"custom_scan","path":")") +
                               escapedOutside + R"("})");
    }
    assert(!jobs::startJob());
    assert(mock::lastPath() == "/api/jobs/job-bad-backend/progress");
    assert(mock::lastBody().find("\"failed\"") != std::string::npos);
    mock::reset();

    // 8. Auth & Pairing must NOT fake success
    assert(auth::storeCredential("1234567890abcdef1234"));
    assert(!auth::authenticateAgent());
    const std::string code = pairing::requestPairing();
    assert(pairing::submitPairingCode(code, "enroll-tok"));
    assert(!pairing::verifyPairingCode());

    std::cout << "All security gate & integration refusal tests passed" << std::endl;
    return 0;
}
