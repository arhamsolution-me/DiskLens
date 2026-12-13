#include "../common/declarations.cpp"

#include <cassert>
#include <filesystem>
#include <fstream>
#include <iostream>
#include <string>

namespace fs = std::filesystem;
using namespace disklens;

int main() {
    assert(utility::trim("  hello \t\r\n") == "hello");
    assert(utility::trim("   \t ") == "");
    assert(utility::toLower("AbC-123_XyZ") == "abc-123_xyz");

    const std::string ts = utility::currentTimestamp();
    assert(ts.size() == 19);
    assert(ts[4] == '-' && ts[7] == '-' && ts[10] == ' ' && ts[13] == ':' && ts[16] == ':');

    assert(utility::isSafeId("agent_1-abc"));
    assert(!utility::isSafeId(""));
    assert(!utility::isSafeId("../bad"));
    assert(!utility::isSafeId("bad/id"));
    assert(!utility::isSafeId(std::string(101, 'a')));

    const std::string os = utility::getOsName();
#ifdef _WIN32
    assert(os == "Windows");
#elif defined(__linux__)
    assert(os == "Linux");
#else
    assert(os == "Unknown");
#endif

    const fs::path base = fs::absolute("build/test_common_dir");
    std::error_code ec;
    fs::remove_all(base, ec);
    assert(utility::ensureDirectory(base.string()));
    assert(!utility::fileExists(base.string()));

    const fs::path sampleFile = base / "sample.txt";
    {
        std::ofstream out(sampleFile);
        out << "ok\n";
    }
    assert(utility::fileExists(sampleFile.string()));

    const fs::path logDir = base / "logs";
    assert(logger::initialize(logDir.string()));
    logger::logInfo("info test");
    logger::logWarning("warn test");
    logger::logError("error test");
    logger::logSecurityEvent("rejected command\nfake line\r\x1b[31mred");

    std::ifstream agentLog(logDir / "agent.log");
    std::string agentContent((std::istreambuf_iterator<char>(agentLog)),
                             std::istreambuf_iterator<char>());
    assert(agentContent.find("[INFO] info test") != std::string::npos);
    assert(agentContent.find("[SECURITY] rejected command fake line") != std::string::npos);
    assert(agentContent.find("\nfake line") == std::string::npos);

    std::ifstream secLog(logDir / "security.log");
    std::string secContent((std::istreambuf_iterator<char>(secLog)),
                           std::istreambuf_iterator<char>());
    assert(secContent.find("[SECURITY] rejected command fake line") != std::string::npos);
    assert(secContent.find("[INFO] info test") == std::string::npos);

    std::cout << "All common tests passed" << std::endl;
    return 0;
}
