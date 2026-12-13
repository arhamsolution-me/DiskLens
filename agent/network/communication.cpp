// HTTPS has no permanent connection: "connected" means the last TLS check
// or request reached the backend.
#include "external.hpp"
#include "network.hpp"
#include "security.hpp"

#include <atomic>

namespace network {
namespace {
std::atomic<bool> g_connected{false};
}

bool connect() {
    const std::string url = getBaseUrl();
    if (url.empty()) {
        logError("connect() called before initializeClient()");
        return false;
    }
    g_connected = security::validateConnection(url, getCaBundlePath());
    if (g_connected) logInfo("connected to backend");
    return g_connected;
}

void disconnect() {
    if (g_connected.exchange(false)) logInfo("disconnected from backend");
}

bool reconnect() {
    disconnect();
    return connect();
}

bool isConnected() {
    return g_connected;
}

// Returns the response so the caller can keep unsent data when !ok().
HttpResponse sendMessage(const std::string& endpoint, const std::string& jsonBody) {
    if (!g_connected) {
        HttpResponse response;
        response.error = "not connected";
        return response;
    }
    HttpResponse response = post(endpoint, jsonBody);
    if (!response.ok()) {
        handleError(response);
        if (response.status == 0) g_connected = false;
    }
    return response;
}

} // namespace network
