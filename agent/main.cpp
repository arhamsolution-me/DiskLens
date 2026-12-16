#include "common/constants.cpp"
#include "common/declarations.cpp"

#include <chrono>
#include <exception>
#include <filesystem>
#include <iostream>
#include <string>
#include <thread>

using namespace disklens;

// Chalane ka tareeqa:  disklens-agent  [--register PAIRING_CODE]
int main(int argc, char* argv[]) {
    if (argc >= 2 && std::string(argv[1]) == "--scanner-worker") {
        return disklens::scanner::runScannerEngineWorker();
    }
    if (argc != 1 && !(argc == 3 && std::string(argv[1]) == "--register" && argv[2][0] != '\0')) {
        std::cerr << "Usage: disklens-agent [--register <code>]\n";
        return 2;
    }

    try {
        lifecycle::handleShutdown();
        const std::string appHome = utility::getAppHome();
        const std::string configPath =
            (std::filesystem::path(appHome) / "config" / "agent.json").string();
        const std::string dataDirectory =
            (std::filesystem::path(appHome) / "data").string();

        if (!lifecycle::startup(configPath, dataDirectory)) {
            return 1;
        }

        // Aarzi: baad mein pairing code Developer 2 ka module dega
        if (argc == 3) {
            if (!agent::registerWithCode(argv[2])) {
                lifecycle::shutdown();
                return 1;
            }
        }

        logger::logInfo("Press Ctrl+C to stop");
        const auto healthGap = std::chrono::seconds(constants::HEALTH_CHECK_SECONDS);
        auto nextCheck = std::chrono::steady_clock::now() + healthGap;

        while (!lifecycle::shutdownRequested()) {
            std::this_thread::sleep_for(std::chrono::milliseconds(200));
            if (std::chrono::steady_clock::now() >= nextCheck) {
                if (!lifecycle::checkHealth()) logger::logWarning("Health check failed");
                nextCheck += healthGap;
            }
        }

        lifecycle::shutdown();
        return 0;
    } catch (const std::exception& error) {
        logger::logError(std::string("Unexpected error: ") + error.what());
        lifecycle::shutdown();
        return 1;
    }
}
