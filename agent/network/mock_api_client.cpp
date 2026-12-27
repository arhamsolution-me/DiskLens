#include <nlohmann/json.hpp>
// AARZI: Developer 3 ka api_client.cpp ke bajaye tests aur API=mock build ke liye.
// Ye asal server se baat nahi karta.
#include "../common/declarations.cpp"

#include <mutex>

namespace {

std::mutex mockMutex;
disklens::HttpResponse forced;
bool useForced = false;
std::string path_;
std::string body_;
std::string baseUrl_;
std::string caBundle_;
std::string token_;

bool hasLineBreak(const std::string& s) {
    return s.find_first_of("\r\n") != std::string::npos;
}

}  // namespace

// Sirf tests ke liye
namespace disklens::mock {

void setResponse(int status, const std::string& body) {
    std::lock_guard<std::mutex> lock(mockMutex);
    forced = {status, body, ""};
    useForced = true;
}
void reset() {
    std::lock_guard<std::mutex> lock(mockMutex);
    useForced = false;
    path_.clear();
    body_.clear();
    baseUrl_.clear();
    caBundle_.clear();
    token_.clear();
}
std::string lastPath() {
    std::lock_guard<std::mutex> lock(mockMutex);
    return path_;
}
std::string lastBody() {
    std::lock_guard<std::mutex> lock(mockMutex);
    return body_;
}

}  // namespace disklens::mock

namespace disklens::api {

bool initializeClient(const std::string& baseUrl) {
    return initializeClient(baseUrl, "");
}

bool initializeClient(const std::string& baseUrl, const std::string& caBundlePath) {
    std::string url = baseUrl;
    while (!url.empty() && url.back() == '/') url.pop_back();
    if ((url.rfind("https://", 0) != 0 && url != "http://localhost:3000") || url.size() <= 8 || hasLineBreak(url)) {
        logger::logSecurityEvent("backend URL rejected: expected HTTPS or local test server");
        return false;
    }

    std::lock_guard<std::mutex> lock(mockMutex);
    baseUrl_ = url;
    caBundle_ = caBundlePath;
    token_.clear();
    logger::logWarning("Using MOCK api_client: nothing is sent to a real server");
    return true;
}

void setAuthToken(const std::string& token) {
    if (hasLineBreak(token)) {
        logger::logSecurityEvent("auth token rejected: contains a line break");
        return;
    }
    std::lock_guard<std::mutex> lock(mockMutex);
    token_ = token;
}

std::string getBaseUrl() {
    std::lock_guard<std::mutex> lock(mockMutex);
    return baseUrl_;
}

std::string getCaBundlePath() {
    std::lock_guard<std::mutex> lock(mockMutex);
    return caBundle_;
}

HttpResponse post(const std::string& path, const std::string& body,
                  const std::string& token) {
    std::lock_guard<std::mutex> lock(mockMutex);
    const std::string effectiveToken = !token.empty() ? token : token_;
    if (hasLineBreak(effectiveToken)) {
        logger::logSecurityEvent("auth token rejected: contains a line break");
        return {0, "", "invalid auth token"};
    }
    path_ = path;
    body_ = body;
    if (useForced) return forced;
    if (path.find("/results") != std::string::npos) {
        auto count = nlohmann::json::parse(body).at("files").size();
        return {200, nlohmann::json({{"accepted", count}}).dump(), ""};
    }
    if (path == "/api/agents/register") {
        return {201, R"({"agentId":"mock-agent-1","enrollmentToken":"mock-enrollment-token-123456"})", ""};
    }
    if (path == "/api/agents/authenticate" || path == "/api/agents/refresh") {
        return {200, R"({"agentId":"mock-agent-1","accessToken":"mock-access-token-123456","refreshToken":"mock-refresh-token-123456","expiresIn":900})", ""};
    }
    if (path == "/api/agents/jobs/next") {
        return {204, "", ""};
    }
    return {200, "{}", ""};
}

HttpResponse get(const std::string& path, const std::string& token) {
    return post(path, "", token);
}

HttpResponse put(const std::string& path, const std::string& body,
                 const std::string& token) {
    return post(path, body, token);
}

bool handleError(const HttpResponse& response) {
    if (response.status >= 200 && response.status < 300) return false;
    if (response.status == 0) {
        logger::logError("request failed: " + response.error);
        return true;
    }
    logger::logError("backend returned HTTP " + std::to_string(response.status));
    return response.status == 408 || response.status == 429 || response.status >= 500;
}

}  // namespace disklens::api
