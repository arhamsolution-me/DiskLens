#include "../reporting/upload_queue.h"
#include "../common/declarations.cpp"

#include <cassert>
#include <cstdlib>
#include <filesystem>
#include <fstream>
#include <iostream>
#include <nlohmann/json.hpp>
#include <string>
#include <vector>

namespace fs = std::filesystem;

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

using namespace disklens;

int main() {
    const fs::path base = fs::absolute("build/test_modules_dir");
    const fs::path dataDir = base / "data";
    const fs::path damagedDir = base / "damaged";
    const fs::path logDir = base / "logs";
    std::error_code ec;
    fs::remove_all(base, ec);
    fs::create_directories(dataDir, ec);
    fs::create_directories(damagedDir, ec);
    setEnvVar("DISKLENS_HOME", base.string());
    assert(logger::initialize(logDir.string()));
    assert(api::initializeClient("https://localhost:3000"));

    // Damaged installation ID is replaced cleanly
    {
        std::ofstream out(damagedDir / "installation_id.txt");
        out << "bad-id\n";
    }
    const DeviceInfo damagedInfo = device::getDeviceInfo(damagedDir.string());
    assert(damagedInfo.installationId.size() == 36);
    assert(!damagedInfo.deviceName.empty());
    assert(!damagedInfo.osName.empty());

    // Registration persistence & verification
    const DeviceInfo info = device::getDeviceInfo(dataDir.string());
    const DeviceInfo infoAgain = device::getDeviceInfo(dataDir.string());
    assert(info.installationId == infoAgain.installationId);

    {
        std::ofstream out(dataDir / "registration.json");
        out << "{damaged";
    }
    std::string agentId;
    assert(!registration::checkRegistration(dataDir.string(), agentId));

    // Missing installationId or pairingCode fails
    assert(!registration::registerDevice(DeviceInfo{}, "PAIR12", dataDir.string()).success);
    assert(!registration::registerDevice(info, "", dataDir.string()).success);

    // Non-2xx or incomplete reply fails
    mock::setResponse(500, "{}");
    RegistrationResult res;
    assert(!registration::verifyRegistration({500, "{}", ""}, res));
    assert(!registration::verifyRegistration({200, R"({"agentId":"a1"})", ""}, res));
    assert(!registration::verifyRegistration({200, R"({"agentId":"../bad","enrollmentToken":"t"})", ""}, res));

    mock::reset();
    res = registration::registerDevice(info, "PAIR12", dataDir.string());
    assert(res.success);
    assert(res.agentId == "mock-agent-1");
    assert(res.enrollmentToken == "mock-enrollment-token-123456");
    assert(mock::lastPath() == "/api/agents/authenticate");
    assert(registration::checkRegistration(dataDir.string(), agentId));
    assert(agentId == "mock-agent-1");

    // Heartbeat & shared api::setAuthToken store
    api::setAuthToken("token-from-api-store");
    heartbeat::setAccessToken("token-from-heartbeat");
    mock::setResponse(0, "");
    assert(!heartbeat::sendHeartbeat());
    assert(!heartbeat::checkServerStatus());

    mock::reset();
    assert(heartbeat::sendHeartbeat());
    assert(heartbeat::checkServerStatus());
    assert(mock::lastPath() == "/api/agents/heartbeat");

    // Reporting
    assert(reporting::reportScannerError("job-1", "scanner crashed", ""));
    assert(mock::lastPath() == "/api/jobs/job-1/error");
    assert(reporting::reportError("", "x", ""));
    assert(!reporting::reportError("../bad", "x", ""));

    ScanProgress prog;
    prog.jobId = "job-1";
    prog.filesScanned = 12;
    prog.bytesScanned = 4096;
    prog.percent = 100;
    reporting::updateScanProgress(prog);
    assert(reporting::reportProgress(""));
    assert(mock::lastPath() == "/api/jobs/job-1/progress");

    // Batching: >5000 results split into <=5000 chunks for Backend validation
    std::vector<std::string> manyRecords;
    manyRecords.reserve(5005);
    for (int i = 0; i < 5005; ++i) {
        manyRecords.push_back(nlohmann::json({
            {"name", "file_" + std::to_string(i) + ".txt"},
            {"path", "C:\\scan\\file_" + std::to_string(i) + ".txt"},
            {"extension", ".txt"},
            {"size", 10},
            {"lastModified", 1700000000}
        }).dump());
    }
    assert(!reporting::reportResults("job-batch", {R"({"token":"secret"})"}));
    mock::setResponse(200, R"({"accepted":1})");
    assert(reporting::reportResults("job-batch", {R"({"name":"token","path":"content=x"})"}));
    mock::setResponse(200, R"({"accepted":0})");
    assert(!reporting::reportResults("job-batch", {manyRecords.front()}));
    mock::setResponse(400, "{}");
    assert(!reporting::reportResults("job-batch", {manyRecords.front()}));
    mock::reset();
    assert(reporting::reportResults("job-batch", manyRecords));
    assert(mock::lastPath() == "/api/jobs/job-batch/results");
    {
        const nlohmann::json lastBatch = nlohmann::json::parse(mock::lastBody());
        assert(lastBatch["files"].is_array());
        assert(lastBatch["files"].size() == 5);
    }

    const auto replay = "test-resume";
    if (!uploads::queued(replay)) assert(uploads::append(replay, {manyRecords.front()}, 0));
    assert(!uploads::append(replay, {manyRecords.front()}, 0));
    mock::setResponse(400, "{}");
    assert(!uploads::pump(replay,1,10,"completed"));
    assert(uploads::queued(replay)==1);
    mock::reset();
    assert(uploads::pump(replay,1,10,"completed"));
    assert(uploads::queued(replay)==0);
    std::cout << "All module tests passed" << std::endl;
    return 0;
}
