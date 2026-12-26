#include "../common/constants.cpp"
#include "../common/declarations.cpp"

#include <cassert>
#include <filesystem>
#include <fstream>
#include <iostream>
#include <nlohmann/json.hpp>

namespace fs = std::filesystem;
using namespace disklens;

int main() {
    const fs::path dir = fs::absolute("build/test_config");
    std::error_code ec;
    fs::remove_all(dir, ec);
    fs::create_directories(dir, ec);
    assert(logger::initialize((dir / "logs").string()));

    const std::string cfgPath = (dir / "agent.json").string();

    // Missing file creates default agent.json with all fields (including empty scanner fields)
    AgentConfig cfg;
    assert(config::loadConfig(cfgPath, cfg));
    assert(cfg.backendUrl == constants::DEFAULT_BACKEND_URL);
    assert(cfg.heartbeatIntervalSeconds == constants::DEFAULT_HEARTBEAT_SECONDS);
    assert(cfg.logDirectory == constants::DEFAULT_LOG_DIR);
    assert(cfg.scannerPath.empty());
    assert(cfg.scannerSha256.empty());
    assert(cfg.allowedScanRoots.empty());

    {
        std::ifstream in(cfgPath);
        nlohmann::json saved = nlohmann::json::parse(in);
        assert(saved["backendUrl"] == constants::DEFAULT_BACKEND_URL);
        assert(saved.contains("scannerPath") && saved["scannerPath"] == "");
        assert(saved.contains("scannerSha256") && saved["scannerSha256"] == "");
        assert(saved.contains("allowedScanRoots") && saved["allowedScanRoots"].is_array() &&
               saved["allowedScanRoots"].empty());
    }

    // Invalid JSON rejected without modifying cfg
    {
        std::ofstream out(cfgPath, std::ios::trunc);
        out << "{bad json";
    }
    assert(!config::loadConfig(cfgPath, cfg));

    {
        std::ofstream out(cfgPath, std::ios::trunc);
        out << "[]";
    }
    assert(!config::loadConfig(cfgPath, cfg));

    // Non-loopback HTTP URL rejected
    {
        std::ofstream out(cfgPath, std::ios::trunc);
        out << R"({"backendUrl":"http://example.org:3000","heartbeatIntervalSeconds":30,"logDirectory":"logs"})";
    }
    assert(!config::loadConfig(cfgPath, cfg));

    // Non-string backendUrl rejected
    {
        std::ofstream out(cfgPath, std::ios::trunc);
        out << R"({"backendUrl":123,"heartbeatIntervalSeconds":30,"logDirectory":"logs"})";
    }
    assert(!config::loadConfig(cfgPath, cfg));

    // Invalid heartbeatIntervalSeconds values rejected
    {
        std::ofstream out(cfgPath, std::ios::trunc);
        out << R"({"backendUrl":"https://localhost:3000","heartbeatIntervalSeconds":4,"logDirectory":"logs"})";
    }
    assert(!config::loadConfig(cfgPath, cfg));

    {
        std::ofstream out(cfgPath, std::ios::trunc);
        out << R"({"backendUrl":"https://localhost:3000","heartbeatIntervalSeconds":3601,"logDirectory":"logs"})";
    }
    assert(!config::loadConfig(cfgPath, cfg));

    {
        std::ofstream out(cfgPath, std::ios::trunc);
        out << R"({"backendUrl":"https://localhost:3000","heartbeatIntervalSeconds":"30","logDirectory":"logs"})";
    }
    assert(!config::loadConfig(cfgPath, cfg));

    // Empty logDirectory rejected
    {
        std::ofstream out(cfgPath, std::ios::trunc);
        out << R"({"backendUrl":"https://localhost:3000","heartbeatIntervalSeconds":30,"logDirectory":"   "})";
    }
    assert(!config::loadConfig(cfgPath, cfg));

    // Save & load round-trip including scanner fields
    AgentConfig custom;
    custom.backendUrl = "https://example.local:8443";
    custom.heartbeatIntervalSeconds = 15;
    custom.logDirectory = "custom_logs";
    custom.scannerPath = "/opt/disklens/scanner";
    custom.scannerSha256 = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
    custom.allowedScanRoots = {"/home/user", "/var/data"};
    assert(config::saveConfig(cfgPath, custom));

    AgentConfig reloaded;
    assert(config::loadConfig(cfgPath, reloaded));
    assert(reloaded.backendUrl == custom.backendUrl);
    assert(reloaded.heartbeatIntervalSeconds == 15);
    assert(reloaded.logDirectory == "custom_logs");
    assert(reloaded.scannerPath == custom.scannerPath);
    assert(reloaded.scannerSha256 == custom.scannerSha256);
    assert(reloaded.allowedScanRoots == custom.allowedScanRoots);

    assert(config::resetConfig(cfgPath, cfg));
    assert(cfg.backendUrl == constants::DEFAULT_BACKEND_URL);

    std::cout << "All config tests passed" << std::endl;
    return 0;
}
