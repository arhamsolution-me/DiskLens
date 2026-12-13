#include "../common/declarations.cpp"

#include <chrono>
#include <string>

namespace disklens::auth {

struct AuthTokenState {
    std::string access_token;
    std::chrono::system_clock::time_point expires_at{};
    bool revoked = false;
};

AuthTokenState& getAuthTokenState() {
    static AuthTokenState state;
    return state;
}

bool validateCredential(const std::string& credential) {
    if (credential.size() < 16 || getAuthTokenState().revoked) {
        return false;
    }
    return true;
}

bool authenticateAgent() {
    std::string credential;
    if (!retrieveCredential(credential) || !validateCredential(credential)) {
        return false;
    }
    auto& state = getAuthTokenState();
    state.access_token.clear();
    state.expires_at = {};
    logger::logError("Auth: authenticateAgent not implemented");
    return false;
}

bool refreshCredential() {
    auto& state = getAuthTokenState();
    if (state.revoked) {
        deleteCredential();
        state.access_token.clear();
        return false;
    }
    auto remaining = std::chrono::duration_cast<std::chrono::seconds>(
        state.expires_at - std::chrono::system_clock::now());
    if (remaining.count() <= 60) {
        return authenticateAgent();
    }
    return !state.access_token.empty();
}

void revokeCredential() {
    auto& state = getAuthTokenState();
    state.revoked = true;
    state.access_token.clear();
    deleteCredential();
}

}
