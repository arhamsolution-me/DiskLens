#include "../common/declarations.cpp"

#include <cassert>
#include <cstdlib>
#include <filesystem>
#include <fstream>
#include <iostream>
#include <string>

namespace fs = std::filesystem;

namespace disklens::mock {
void setResponse(int status, const std::string& body);
void reset();
std::string lastPath();
std::string lastBody();
}

static void setEnvVar(const char* name, const std::string& value) {
#ifdef _WIN32
    _putenv_s(name, value.c_str());
#else
    setenv(name, value.c_str(), 1);
#endif
}

using namespace disklens;

int main() {
    const fs::path base = fs::absolute("build/test_auth_home");
    std::error_code ec;
    fs::remove_all(base, ec);
    fs::create_directories(base / "data", ec);
    fs::create_directories(base / "logs", ec);
    setEnvVar("DISKLENS_HOME", base.string());

    assert(logger::initialize((base / "logs").string()));
    assert(api::initializeClient("https://localhost:3000"));
    mock::reset();
    auth::revokeCredential();

    // 1. OS credential store persists across cache clear / simulated restart
    assert(security::saveCredential("disklens_agent_credential",
                                    "refresh:mock-agent-1:initial-refresh-token-12345"));
    std::string loaded;
    assert(security::getCredential("disklens_agent_credential", loaded));
    assert(loaded == "refresh:mock-agent-1:initial-refresh-token-12345");

#ifdef _WIN32
    const fs::path credFile = base / "data" / "credentials.bin";
    assert(fs::exists(credFile));
    {
        std::ifstream in(credFile, std::ios::binary);
        std::string raw((std::istreambuf_iterator<char>(in)),
                        std::istreambuf_iterator<char>());
        assert(raw.find("initial-refresh-token-12345") == std::string::npos);
    }
#else
    const fs::path credFile = base / "data" / "credentials.json";
    assert(fs::exists(credFile));
    const auto perms = fs::status(credFile).permissions();
    assert((perms & fs::perms::group_all) == fs::perms::none);
    assert((perms & fs::perms::others_all) == fs::perms::none);
#endif

    // 2. Reject invalid / incomplete / mismatched agentId / oversized expiresIn responses
    mock::setResponse(401, R"({"error":"unauthorized"})");
    assert(!auth::authenticateAgent("mock-enrollment-token-123456", "mock-agent-1"));

    mock::setResponse(200, R"({"agentId":"wrong-agent","accessToken":"access-token-123456789","refreshToken":"refresh-token-123456789","expiresIn":900})");
    assert(!auth::authenticateAgent("mock-enrollment-token-123456", "mock-agent-1"));

    mock::setResponse(200, R"({"agentId":"mock-agent-1","accessToken":"short","refreshToken":"refresh-token-123456789","expiresIn":900})");
    assert(!auth::authenticateAgent("mock-enrollment-token-123456", "mock-agent-1"));

    mock::setResponse(200, R"({"agentId":"mock-agent-1","accessToken":"access-token-123456789","refreshToken":"refresh-token-123456789","expiresIn":9999999999})");
    assert(!auth::authenticateAgent("mock-enrollment-token-123456", "mock-agent-1"));

    mock::setResponse(200, R"({"agentId":"mock-agent-1","accessToken":"access token with space","refreshToken":"refresh-token-123456789","expiresIn":900})");
    assert(!auth::authenticateAgent("mock-enrollment-token-123456", "mock-agent-1"));

    // 3. Full enrollment -> authenticate -> refresh token rotation -> heartbeat flow
    mock::reset();
    const DeviceInfo info = device::getDeviceInfo((base / "data").string());
    const RegistrationResult reg =
        registration::registerDevice(info, "PAIR12", (base / "data").string());
    assert(reg.success);
    assert(reg.agentId == "mock-agent-1");
    assert(mock::lastPath() == "/api/agents/authenticate");

    // Stored credential was rotated from enrollment token to refresh token
    assert(auth::retrieveCredential(loaded));
    assert(loaded == "refresh:mock-agent-1:mock-refresh-token-123456");

    // Heartbeat succeeds using access token stored in api::setAuthToken
    assert(heartbeat::sendHeartbeat());
    assert(mock::lastPath() == "/api/agents/heartbeat");

    // Valid access token avoids unnecessary refresh
    assert(auth::refreshCredential());
    assert(mock::lastPath() == "/api/agents/heartbeat");

    // Refresh via authenticateAgent() rotates refresh token cleanly
    mock::setResponse(200, R"({"agentId":"mock-agent-1","accessToken":"rotated-access-token-987654","refreshToken":"rotated-refresh-token-987654","expiresIn":900})");
    assert(auth::authenticateAgent());
    assert(mock::lastPath() == "/api/agents/refresh");
    assert(auth::retrieveCredential(loaded));
    assert(loaded == "refresh:mock-agent-1:rotated-refresh-token-987654");

    // 4. Revocation deletes persisted credential file and blocks further refresh
    auth::revokeCredential();
    assert(!fs::exists(credFile));
    assert(!auth::retrieveCredential(loaded));
    assert(!auth::refreshCredential());

    std::cout << "All auth & credential persistence tests passed" << std::endl;
    return 0;
}
