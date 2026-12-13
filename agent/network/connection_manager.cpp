#include "../common/declarations.cpp"

#include <algorithm>
#include <condition_variable>
#include <mutex>
#include <random>

namespace disklens::network {
namespace {

std::mutex g_mutex;
std::condition_variable g_wake;
bool g_stop = false;

// Sleeps, but returns true at once if stopConnectionManager() is called.
bool waitOrStop(std::chrono::milliseconds duration) {
    std::unique_lock<std::mutex> lock(g_mutex);
    return g_wake.wait_for(lock, duration, [] { return g_stop; });
}

// Random 50-100% of the delay, so many agents do not retry together.
std::chrono::milliseconds withJitter(std::chrono::milliseconds delay) {
    static thread_local std::mt19937 generator{std::random_device{}()};
    std::uniform_int_distribution<long long> pick(delay.count() / 2, delay.count());
    return std::chrono::milliseconds(pick(generator));
}

} // namespace

bool handleConnectionLoss(const RetryPolicy& policy) {
    logger::logWarning("connection lost, retrying");
    disconnect();
    auto delay = policy.initialDelay;
    while (!waitOrStop(withJitter(delay))) {
        if (reconnect() && heartbeat::checkServerStatus()) {
            logger::logInfo("connection restored");
            return true;
        }
        disconnect();
        delay = std::min(delay * 2, policy.maxDelay);
    }
    return false;
}

void manageConnection(const RetryPolicy& policy) {
    if (!isConnected() && !connect() && !handleConnectionLoss(policy)) return;
    while (!waitOrStop(policy.checkInterval)) {
        if (isConnected() && heartbeat::checkServerStatus()) continue;
        if (!handleConnectionLoss(policy)) break;
    }
    disconnect();
}

void stopConnectionManager() {
    {
        std::lock_guard<std::mutex> lock(g_mutex);
        g_stop = true;
    }
    g_wake.notify_all();
}

void resetConnectionManager() {
    std::lock_guard<std::mutex> lock(g_mutex);
    g_stop = false;
}

} // namespace disklens::network
