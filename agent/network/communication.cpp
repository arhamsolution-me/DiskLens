// HTTPS has no permanent connection: "connected" means the last TLS check
// or request reached the backend.
#include "../common/declarations.cpp"

#include <atomic>

namespace disklens::network {
namespace {
std::atomic<bool> g_connected{false};
}

bool connect() {
    const std::string url = api::getBaseUrl();
    if (url.empty()) {
        logger::logError("connect() called before initializeClient()");
        return false;
    }
    g_connected = security::validateConnection(url, api::getCaBundlePath());
    if (g_connected) logger::logInfo("connected to backend");
    return g_connected;
}

void disconnect() {
    if (g_connected.exchange(false)) logger::logInfo("disconnected from backend");
}

bool reconnect() {
    disconnect();
    return connect();
}

bool isConnected() {
    return g_connected;
}

// Returns the response so the caller can keep unsent data when status is not 2xx.
HttpResponse sendMessage(const std::string& endpoint, const std::string& jsonBody) {
    if (!g_connected) {
        HttpResponse response;
        response.error = "not connected";
        return response;
    }
    HttpResponse response = api::post(endpoint, jsonBody, "");
    if (response.status < 200 || response.status >= 300) {
        api::handleError(response);
        if (response.status == 0) g_connected = false;
    }
    return response;
}

} // namespace disklens::network
