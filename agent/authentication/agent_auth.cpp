#include "../common/declarations.cpp"

#include <cctype>
#include <atomic>
#include <chrono>
#include <cstdint>
#include <mutex>
#include <nlohmann/json.hpp>
#include <string>

namespace disklens::auth {
namespace {

using Json = nlohmann::json;

constexpr const char* kEnrollmentPrefix = "enrollment:";
constexpr const char* kRefreshPrefix = "refresh:";

struct AuthTokenState {
    std::string access_token;
    std::chrono::system_clock::time_point expires_at{};
    bool revoked = false;
};

AuthTokenState tokenState;
std::atomic<bool> temporaryAuthFailure{false};
std::mutex tokenMutex;

bool isValidTokenFormat(const std::string& token) {
    if (token.size() < 16 || token.size() > 512) return false;
    for (unsigned char ch : token) {
        if (std::iscntrl(ch) || std::isspace(ch)) return false;
    }
    return true;
}

bool applyTokenResponse(const HttpResponse& response,
                        const std::string& expectedAgentId) {
    if (response.status < 200 || response.status >= 300) {
        logger::logError("Auth: token request failed with HTTP status " +
                         std::to_string(response.status));
        return false;
    }

    const Json data = Json::parse(response.body, nullptr, false);
    if (!data.is_object() || !data.contains("agentId") ||
        !data["agentId"].is_string() || !data.contains("accessToken") ||
        !data["accessToken"].is_string() || !data.contains("refreshToken") ||
        !data["refreshToken"].is_string() || !data.contains("expiresIn") ||
        !data["expiresIn"].is_number_integer()) {
        logger::logError("Auth: token response is incomplete");
        return false;
    }

    const std::string agentId = data["agentId"].get<std::string>();
    const std::string accessToken = data["accessToken"].get<std::string>();
    const std::string refreshToken = data["refreshToken"].get<std::string>();
    const std::int64_t expiresIn = data["expiresIn"].get<std::int64_t>();
    if (!utility::isSafeId(agentId) || agentId != expectedAgentId ||
        !isValidTokenFormat(accessToken) ||
        !isValidTokenFormat(refreshToken) ||
        expiresIn <= 0 || expiresIn > 24 * 60 * 60) {
        logger::logError("Auth: token response failed validation");
        return false;
    }

    if (!storeCredential(std::string(kRefreshPrefix) + agentId + ":" + refreshToken)) {
        logger::logError("Auth: could not store refresh credential");
        return false;
    }

    api::setAuthToken(accessToken);
    {
        std::lock_guard<std::mutex> lock(tokenMutex);
        tokenState.access_token = accessToken;
        tokenState.expires_at =
            std::chrono::system_clock::now() + std::chrono::seconds(expiresIn);
        tokenState.revoked = false;
    }
    return true;
}

bool requestToken(const std::string& endpoint, const Json& body,
                  const std::string& agentId) {
    const HttpResponse response = api::post(endpoint, body.dump(), "");
    temporaryAuthFailure = response.status == 0 || response.status == 408 ||
                           response.status == 429 || response.status >= 500;
    return applyTokenResponse(response, agentId);
}

bool requestEnrollmentAuthentication(const std::string& enrollmentToken,
                                     const std::string& agentId) {
    return requestToken(
        "/api/agents/authenticate",
        Json{{"agentId", agentId}, {"enrollmentToken", enrollmentToken}},
        agentId);
}

}  // namespace

bool validateCredential(const std::string& credential) {
    std::lock_guard<std::mutex> lock(tokenMutex);
    return credential.size() >= 16 && !tokenState.revoked;
}

bool authenticateAgent() {
    temporaryAuthFailure = false;
    std::string storedCredential;
    if (!retrieveCredential(storedCredential) || storedCredential.empty()) {
        return false;
    }

    if (storedCredential.compare(0, std::string(kEnrollmentPrefix).size(),
                                 kEnrollmentPrefix) == 0) {
        const std::string value = storedCredential.substr(
            std::string(kEnrollmentPrefix).size());
        const std::size_t separator = value.find(':');
        if (separator == std::string::npos) return false;
        const std::string agentId = value.substr(0, separator);
        const std::string enrollmentToken = value.substr(separator + 1);
        if (!utility::isSafeId(agentId) || enrollmentToken.size() < 16) return false;
        return requestEnrollmentAuthentication(enrollmentToken, agentId);
    }

    std::string refreshToken = storedCredential;
    std::string agentId;
    if (storedCredential.compare(0, std::string(kRefreshPrefix).size(),
                                 kRefreshPrefix) == 0) {
        const std::string value = storedCredential.substr(
            std::string(kRefreshPrefix).size());
        const std::size_t separator = value.find(':');
        if (separator == std::string::npos) return false;
        agentId = value.substr(0, separator);
        refreshToken = value.substr(separator + 1);
    }
    if (refreshToken.size() < 16 || !utility::isSafeId(agentId)) return false;

    return requestToken("/api/agents/refresh",
                        Json{{"refreshToken", refreshToken}}, agentId);
}

bool isTemporaryAuthFailure() {
    return temporaryAuthFailure.load();
}

bool authenticateAgent(const std::string& enrollmentToken,
                       const std::string& agentId) {
    if (!isValidTokenFormat(enrollmentToken) || !utility::isSafeId(agentId)) {
        return false;
    }
    if (!storeCredential(std::string(kEnrollmentPrefix) + agentId + ":" +
                         enrollmentToken)) {
        logger::logError("Auth: could not store enrollment credential");
        return false;
    }
    return requestEnrollmentAuthentication(enrollmentToken, agentId);
}

bool refreshCredential() {
    std::string currentAccessToken;
    std::chrono::system_clock::time_point expiresAt;
    {
        std::lock_guard<std::mutex> lock(tokenMutex);
        currentAccessToken = tokenState.access_token;
        expiresAt = tokenState.expires_at;
        if (tokenState.revoked) {
            return false;
        }
    }

    if (!currentAccessToken.empty() &&
        expiresAt > std::chrono::system_clock::now() + std::chrono::seconds(60)) {
        return true;
    }
    if (!authenticateAgent()) {
        api::setAuthToken("");
        std::lock_guard<std::mutex> lock(tokenMutex);
        tokenState.access_token.clear();
        tokenState.expires_at = {};
        return false;
    }
    return true;
}

void revokeCredential() {
    {
        std::lock_guard<std::mutex> lock(tokenMutex);
        tokenState.revoked = true;
        tokenState.access_token.clear();
        tokenState.expires_at = {};
    }
    api::setAuthToken("");
    deleteCredential();
    if (state::isRegistered()) {
        state::setState(AgentState::Registered);
    }
}

}  // namespace disklens::auth
