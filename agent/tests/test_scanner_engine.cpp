#include "../common/declarations.cpp"

#include <cassert>
#include <chrono>
#include <filesystem>
#include <fstream>
#include <iostream>
#include <string>
#include <thread>
#include <nlohmann/json.hpp>

namespace fs = std::filesystem;
using json = nlohmann::json;

int main(int argc, char* argv[]) {
    assert(argc >= 3);
    const std::string scannerExe = fs::absolute(fs::u8path(argv[1])).string();
    const std::string scannerSha256 = argv[2];

    const fs::path tempRoot = fs::temp_directory_path() / "disklens_scanner_engine_test";
    std::error_code cleanupEc;
    fs::remove_all(tempRoot, cleanupEc);
    fs::create_directories(tempRoot / "scan" / "sub");
    fs::create_directories(tempRoot / "scan" / "skip_me");
    fs::create_directories(tempRoot / "data");

    {
        json cfgJson = {
            {"backendUrl", "https://localhost:3000"},
            {"heartbeatIntervalSeconds", 30},
            {"logDirectory", (tempRoot / "logs").string()},
            {"scannerPath", scannerExe},
            {"scannerSha256", scannerSha256},
            {"allowedScanRoots", {(tempRoot / "scan").string()}}
        };
        std::ofstream cfgOut(tempRoot / "agent.json", std::ios::trunc);
        cfgOut << cfgJson.dump(4) << '\n';
    }
    assert(disklens::agent::initialize((tempRoot / "agent.json").string(),
                                       (tempRoot / "data").string()));

    const fs::path scanDir = tempRoot / "scan";
    {
        std::ofstream f1(scanDir / "dup1.txt", std::ios::binary);
        f1 << "hello disklens duplicate";
    }
    {
        std::ofstream f2(scanDir / "sub" / "dup2.txt", std::ios::binary);
        f2 << "hello disklens duplicate";
    }
    {
        std::ofstream f3(scanDir / "unique.log", std::ios::binary);
        f3 << "unique content";
    }
    {
        std::ofstream f4(scanDir / "skip_me" / "ignored.txt", std::ios::binary);
        f4 << "hello disklens duplicate";
    }

    std::string bridgeResp;
    assert(disklens::scanner::exchangeScanData("INIT", scannerExe, bridgeResp));
    assert(disklens::scanner::launchScanner(scannerExe, {}));

    const json startPayload = {
        {"jobId", "real-scan-1"},
        {"path", scanDir.string()},
        {"scanMode", "custom_scan"},
        {"skipPaths", json::array({(scanDir / "skip_me").string()})}
    };
    assert(disklens::scanner::exchangeScanData("START", startPayload.dump(), bridgeResp));

    bool finished = false;
    for (int i = 0; i < 40; ++i) {
        assert(disklens::scanner::exchangeScanData("PROGRESS", "real-scan-1", bridgeResp));
        auto prog = json::parse(bridgeResp);
        if (prog.value("progress", 0) == 100) {
            finished = true;
            break;
        }
        std::this_thread::sleep_for(std::chrono::milliseconds(25));
    }
    assert(finished);

    assert(disklens::scanner::exchangeScanData("RESULTS", "real-scan-1", bridgeResp));
    auto res = json::parse(bridgeResp);
    assert(res.value("status", "") == "ok");
    assert(res.contains("records") && res["records"].is_array());
    assert(res["records"].size() == 3);

    int dupCount = 0;
    int uniqueCount = 0;
    for (const auto& rec : res["records"]) {
        assert(rec.contains("name") && rec.contains("path") &&
               rec.contains("extension") && rec.contains("size") &&
               rec.contains("lastModified"));
        if (rec.value("isDuplicate", false)) {
            ++dupCount;
            assert(rec.value("extension", "") == ".txt");
            assert(rec.value("duplicateCount", 0) == 2);
            assert(rec.value("hash", "").size() == 64);
            assert(rec.value("duplicateGroup", "") == rec.value("hash", ""));
        } else {
            ++uniqueCount;
            assert(rec.value("name", "") == "unique.log");
            assert(rec.value("extension", "") == ".log");
            assert(!rec.contains("duplicateGroup"));
        }
    }
    assert(dupCount == 2);
    assert(uniqueCount == 1);

    assert(disklens::scanner::exchangeScanData("STOP", "real-scan-1", bridgeResp));
    disklens::scanner::terminateScanner();
    fs::remove_all(tempRoot, cleanupEc);

    std::cout << "All real scanner engine & duplicate detection tests passed!" << std::endl;
    return 0;
}
