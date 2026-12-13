#include "../common/declarations.cpp"

#include <cassert>
#include <filesystem>
#include <fstream>
#include <iostream>

namespace fs = std::filesystem;

namespace disklens::mock {
void reset();
}

using namespace disklens;

int main() {
    mock::reset();

    const fs::path base = fs::absolute("build/test_agent");
    std::error_code ec;
    fs::remove_all(base, ec);
    fs::create_directories(base / "config", ec);
    fs::create_directories(base / "data", ec);

    const std::string cfgPath = (base / "config" / "agent.json").string();
    const std::string dataDir = (base / "data").string();

    // First run: unregistered -> registerWithCode -> stop
    assert(lifecycle::startup(cfgPath, dataDir));
    assert(agent::getStatus() == "Unregistered");
    assert(agent::registerWithCode("PAIR-999"));
    assert(state::isRegistered());
    assert(agent::getStatus() == "Registered");
    assert(lifecycle::checkHealth());
    lifecycle::shutdown();
    assert(agent::getStatus() == "Stopped");

    // Second run: persisted registration loads as Registered
    assert(lifecycle::startup(cfgPath, dataDir));
    assert(agent::getStatus() == "Registered");
    assert(heartbeat::isRunning());
    assert(lifecycle::checkHealth());
    lifecycle::shutdown();
    assert(agent::getStatus() == "Stopped");

    std::cout << "All agent tests passed" << std::endl;
    return 0;
}
