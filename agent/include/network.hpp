#pragma once
#include <chrono>
#include <string>

namespace network {

struct HttpResponse {
    long status = 0;      // 0 = no HTTP response (network or TLS failure)
    std::string body;
    std::string error;    // transport error text, empty if a response arrived
    bool ok() const { return status >= 200 && status < 300; }
};

// api_client.cpp
bool initializeClient(const std::string& baseUrl, const std::string& caBundlePath = "");
void setAuthToken(const std::string& token);   // empty string removes the token
std::string getBaseUrl();
std::string getCaBundlePath();
HttpResponse get(const std::string& endpoint);
HttpResponse post(const std::string& endpoint, const std::string& jsonBody);
HttpResponse put(const std::string& endpoint, const std::string& jsonBody);
bool handleError(const HttpResponse& response); // logs; true = worth retrying

// communication.cpp
bool connect();
void disconnect();
bool reconnect();
bool isConnected();
HttpResponse sendMessage(const std::string& endpoint, const std::string& jsonBody);

// connection_manager.cpp
struct RetryPolicy {
    std::chrono::milliseconds checkInterval{30000};
    std::chrono::milliseconds initialDelay{1000};
    std::chrono::milliseconds maxDelay{60000};
};
void manageConnection(const RetryPolicy& policy = RetryPolicy{});     // blocking: run in a thread
bool handleConnectionLoss(const RetryPolicy& policy = RetryPolicy{}); // true = reconnected
void stopConnectionManager();   // wakes and ends the two functions above
void resetConnectionManager();  // call before starting the thread again

} // namespace network
