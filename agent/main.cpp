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

        if (argc == 3) {
            if (!agent::registerWithCode(argv[2])) {
                lifecycle::shutdown();
                return 1;
            }
        } else if (state::getState() == AgentState::Unregistered) {
            while (state::getState() == AgentState::Unregistered && !lifecycle::shutdownRequested()) {
                std::string code;
                std::cout << "\nEnter pairing code from DiskLens website: " << std::flush;
                if (!std::getline(std::cin, code)) {
                    break;
                }
                while (!code.empty() && (code.back() == '\r' || code.back() == '\n' || code.back() == ' ' || code.back() == '\t')) {
                    code.pop_back();
                }
                size_t start = code.find_first_not_of(" \t");
                if (start == std::string::npos) {
                    continue;
                }
                code = code.substr(start);
                if (agent::registerWithCode(code)) {
                    std::cout << "Paired successfully! Agent is now connected.\n" << std::flush;
                    break;
                }
                std::cout << "Wrong or expired pairing code. Please try again.\n" << std::flush;
            }
        }

        logger::logInfo("Press Ctrl+C to stop");
        const auto healthGap = std::chrono::seconds(constants::HEALTH_CHECK_SECONDS);
        const auto jobPollGap = std::chrono::seconds(5);
        auto nextCheck = std::chrono::steady_clock::now() + healthGap;
        auto nextJobPoll = std::chrono::steady_clock::now() + std::chrono::seconds(1);

        while (!lifecycle::shutdownRequested()) {
            std::this_thread::sleep_for(std::chrono::milliseconds(200));
            const auto now = std::chrono::steady_clock::now();
            if (now >= nextCheck) {
                if (!lifecycle::checkHealth()) logger::logWarning("Health check failed");
                nextCheck = now + healthGap;
            }
            if (state::isRegistered() && now >= nextJobPoll) {
                // The authenticated job worker owns scan polling and upload offsets.
                trash::pollAndHandleTrashRequest();
                nextJobPoll = now + jobPollGap;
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
