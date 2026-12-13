#include "../common/declarations.cpp"

#include <nlohmann/json.hpp>

#include <atomic>
#include <chrono>
#include <condition_variable>
#include <exception>
#include <mutex>
#include <thread>

namespace disklens::heartbeat {
namespace {

std::thread worker;
std::mutex heartbeatMutex;
std::condition_variable wakeUp;  // band karte waqt foran jagata hai
bool stopRequested = false;
std::string currentAgentId;
std::string accessToken;
std::atomic<bool> running{false};
std::atomic<bool> serverReachable{true};

void loop(int intervalSeconds) {
    std::unique_lock<std::mutex> lock(heartbeatMutex);
    while (!stopRequested) {
        lock.unlock();
        try {
            sendHeartbeat();
        } catch (const std::exception& error) {
            logger::logError(std::string("Heartbeat: ") + error.what());
        }
        lock.lock();
        wakeUp.wait_for(lock, std::chrono::seconds(intervalSeconds),
                        [] { return stopRequested; });
    }
}

}  // namespace

void startHeartbeat(int intervalSeconds, const std::string& agentId) {
    if (running || intervalSeconds < 1) return;
    {
        std::lock_guard<std::mutex> lock(heartbeatMutex);
        stopRequested = false;
        currentAgentId = agentId;
    }
    serverReachable = true;
    running = true;
    worker = std::thread(loop, intervalSeconds);
}

void stopHeartbeat() {
    {
        std::lock_guard<std::mutex> lock(heartbeatMutex);
        stopRequested = true;
    }
    wakeUp.notify_all();
    if (worker.joinable()) worker.join();
    running = false;
}

bool isRunning() { return running; }

void setAccessToken(const std::string& token) {
    std::lock_guard<std::mutex> lock(heartbeatMutex);
    accessToken = token;
}

bool sendHeartbeat() {
    std::string agentId;
    std::string token;
    {
        std::lock_guard<std::mutex> lock(heartbeatMutex);
        agentId = currentAgentId;
        token = accessToken;
    }

    const nlohmann::json body = {{"agentId", agentId}, {"status", "online"}};
    const HttpResponse response =
        api::post("/api/agents/heartbeat", body.dump(), token);

    serverReachable = response.status > 0 && response.status < 500;
    const bool ok = response.status >= 200 && response.status < 300;
    if (!ok) {
        logger::logWarning("Heartbeat: failed, status " +
                           std::to_string(response.status));
    }
    return ok;
}

bool checkServerStatus() { return serverReachable; }

}  // namespace disklens::heartbeat
