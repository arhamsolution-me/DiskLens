#include "../common/declarations.cpp"

#include <filesystem>
#include <mutex>

namespace disklens::agent {
namespace {

std::mutex configMutex;
AgentConfig settings;
std::string configFile;
std::string dataFolder;
bool initialized = false;

}  // namespace

bool initialize(const std::string& configPath, const std::string& dataDirectory) {
    initialized = false;
    state::setState(AgentState::Starting);

    const std::filesystem::path configFilePath(configPath);
    const std::filesystem::path configFolder = configFilePath.parent_path();
    std::filesystem::path appHome = configFolder.filename() == "config"
                                      ? configFolder.parent_path()
                                      : configFolder;
    if (appHome.empty()) appHome = ".";

    const std::filesystem::path defaultLogFolder = appHome / "logs";
    if (!logger::initialize(defaultLogFolder.string())) {
        state::setState(AgentState::Stopped);
        return false;
    }

    AgentConfig loaded;
    if (!config::loadConfig(configPath, loaded)) {
        logger::logError("Agent: initialization failed");
        state::setState(AgentState::Stopped);
        return false;
    }

    std::string logDirectory = loaded.logDirectory;
    const std::filesystem::path logPath(logDirectory);
    if (logPath.is_relative()) {
        logDirectory = (appHome / logPath).lexically_normal().string();
    }

    if (!logger::initialize(logDirectory) ||
        !api::initializeClient(loaded.backendUrl)) {
        logger::logError("Agent: initialization failed");
        state::setState(AgentState::Stopped);
        return false;
    }

    {
        std::lock_guard<std::mutex> lock(configMutex);
        settings = loaded;
        configFile = configPath;
        dataFolder = dataDirectory;
        initialized = true;
    }
    return true;
}

bool start() {
    if (!initialized) return false;

    std::string agentId;
    if (registration::checkRegistration(dataFolder, agentId)) {
        state::setState(AgentState::Registered);
        // Abhi ke liye: Developer 2 ka auth aane par heartbeat us ke baad chalayein
        heartbeat::startHeartbeat(settings.heartbeatIntervalSeconds, agentId);
    } else {
        state::setState(AgentState::Unregistered);
        logger::logInfo("Agent: not registered, waiting for pairing code");
    }
    logger::logInfo("Agent: started, status " + getStatus());
    return true;
}

bool registerWithCode(const std::string& pairingCode) {
    if (!initialized) return false;
    if (state::isRegistered()) {
        logger::logInfo("Agent: already registered");
        return true;
    }

    const DeviceInfo info = device::getDeviceInfo(dataFolder);
    const RegistrationResult result =
        registration::registerDevice(info, pairingCode, dataFolder);
    if (!result.success) return false;

    // TODO (Developer 2): result.enrollmentToken pairing_manager ko dein
    state::setState(AgentState::Registered);
    heartbeat::startHeartbeat(settings.heartbeatIntervalSeconds, result.agentId);
    return true;
}

void stop() {
    state::setState(AgentState::ShuttingDown);
    heartbeat::stopHeartbeat();
    state::setState(AgentState::Stopped);
    initialized = false;
    logger::logInfo("Agent: stopped");
}

bool restart() {
    const std::string configPath = configFile;
    const std::string dataDirectory = dataFolder;
    stop();
    return initialize(configPath, dataDirectory) && start();
}

std::string getStatus() {
    switch (state::getState()) {
        case AgentState::Stopped:       return "Stopped";
        case AgentState::Starting:      return "Starting";
        case AgentState::Unregistered:  return "Unregistered";
        case AgentState::Registered:    return "Registered";
        case AgentState::Paired:        return "Paired";
        case AgentState::Authenticated: return "Authenticated";
        case AgentState::ShuttingDown:  return "ShuttingDown";
    }
    return "Unknown";
}

AgentConfig getConfig() {
    std::lock_guard<std::mutex> lock(configMutex);
    return settings;
}

}  // namespace disklens::agent
