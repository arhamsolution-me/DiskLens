#include "../common/declarations.cpp"

#include <atomic>
#include <csignal>

namespace disklens::lifecycle {
namespace {

std::atomic<bool> stopFlag{false};
bool started = false;

// Signal handler mein sirf flag set karein, baqi kaam main thread karega
void onSignal(int) { stopFlag = true; }

}  // namespace

void handleShutdown() {
    std::signal(SIGINT, onSignal);   // Ctrl+C
    std::signal(SIGTERM, onSignal);  // OS band karne ko kahe
}

bool shutdownRequested() { return stopFlag; }

bool startup(const std::string& configPath, const std::string& dataDirectory) {
    stopFlag = false;
    started = agent::initialize(configPath, dataDirectory) && agent::start();
    return started;
}

void shutdown() {
    if (!started) return;
    agent::stop();
    started = false;
}

bool checkHealth() {
    if (!started) return false;
    if (!state::isRegistered()) return true;
    return heartbeat::isRunning() && heartbeat::checkServerStatus();
}

}  // namespace disklens::lifecycle
