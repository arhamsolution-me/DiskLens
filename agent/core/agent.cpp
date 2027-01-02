#include "../common/constants.cpp"
#include "../common/declarations.cpp"

#include <chrono>
#include <condition_variable>
#include <exception>
#include <filesystem>
#include <mutex>
#include <thread>

namespace disklens::agent {
namespace {

std::mutex configMutex;
AgentConfig settings;
std::string configFile;
std::string dataFolder;
bool initialized = false;

std::mutex workerMutex;
std::condition_variable workerWakeUp;
std::thread jobWorker;
bool workerStopRequested = false;
bool workerRunning = false;

bool isScannerConfigured(const AgentConfig& cfg) {
    return !cfg.scannerPath.empty() && !cfg.scannerSha256.empty() &&
           !cfg.allowedScanRoots.empty();
}

void jobWorkerLoop() {
    const auto pollGap = std::chrono::seconds(constants::JOB_POLL_SECONDS);
    std::unique_lock<std::mutex> lock(workerMutex);
    while (!workerStopRequested) {
        workerWakeUp.wait_for(lock, pollGap, [] { return workerStopRequested; });
        if (workerStopRequested) break;
        lock.unlock();

        try {
            if (state::isRegistered()) {
                if (!auth::refreshCredential()) {
                    logger::logWarning("Agent: auth refresh failed during job poll");
                    if (state::isRegistered()) {
                        state::setState(AgentState::Registered);
                    }
                } else {
                    if (!state::isAuthenticated()) {
                        state::setState(AgentState::Authenticated);
                    }
                    const AgentConfig cfg = getConfig();
                    if (isScannerConfigured(cfg)) {
                        jobs::executeScheduledJob();
                        jobs::startJob();
                    }
                }
            }
        } catch (const std::exception& error) {
            logger::logError(std::string("Agent job worker: ") + error.what());
        }

        lock.lock();
    }
}

void startJobWorker() {
    std::lock_guard<std::mutex> lock(workerMutex);
    if (workerRunning) return;
    workerStopRequested = false;
    workerRunning = true;
    jobWorker = std::thread(jobWorkerLoop);
}

void stopJobWorker() {
    {
        std::lock_guard<std::mutex> lock(workerMutex);
        workerStopRequested = true;
    }
    workerWakeUp.notify_all();
    if (jobWorker.joinable()) jobWorker.join();
    {
        std::lock_guard<std::mutex> lock(workerMutex);
        workerRunning = false;
    }
}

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
    std::string localDataFolder;
    int heartbeatInterval = 0;
    {
        std::lock_guard<std::mutex> lock(configMutex);
        if (!initialized) return false;
        localDataFolder = dataFolder;
        heartbeatInterval = settings.heartbeatIntervalSeconds;
    }

    std::string agentId;
    if (registration::checkRegistration(localDataFolder, agentId)) {
        state::setState(AgentState::Registered);
        if (!auth::refreshCredential()) {
            if (auth::isTemporaryAuthFailure()) {
                logger::logWarning("Agent: backend unavailable; retaining registration and retrying authentication");
                heartbeat::startHeartbeat(heartbeatInterval, agentId);
                startJobWorker();
            } else {
                logger::logWarning("Agent: stored credentials are invalid; pair again with a new code");
                state::setState(AgentState::Unregistered);
            }
        } else {
            state::setState(AgentState::Authenticated);
            heartbeat::startHeartbeat(heartbeatInterval, agentId);
            startJobWorker();
        }
    } else {
        state::setState(AgentState::Unregistered);
        logger::logInfo("Agent: not registered, waiting for pairing code");
    }
    logger::logInfo("Agent: started, status " + getStatus());
    return true;
}

bool registerWithCode(const std::string& pairingCode) {
    std::string localDataFolder;
    int heartbeatInterval = 0;
    {
        std::lock_guard<std::mutex> lock(configMutex);
        if (!initialized) return false;
        localDataFolder = dataFolder;
        heartbeatInterval = settings.heartbeatIntervalSeconds;
    }
    if (state::isRegistered()) {
        logger::logInfo("Agent: already registered");
        return true;
    }

    const DeviceInfo info = device::getDeviceInfo(localDataFolder);
    const RegistrationResult result =
        registration::registerDevice(info, pairingCode, localDataFolder);
    if (!result.success) return false;

    state::setState(AgentState::Authenticated);
    heartbeat::startHeartbeat(heartbeatInterval, result.agentId);
    startJobWorker();
    return true;
}

void stop() {
    state::setState(AgentState::ShuttingDown);
    stopJobWorker();
    heartbeat::stopHeartbeat();
    state::setState(AgentState::Stopped);
    {
        std::lock_guard<std::mutex> lock(configMutex);
        initialized = false;
    }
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
