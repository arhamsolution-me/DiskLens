#include <chrono>
#include <string>

namespace disklens::auth {

bool retrieveCredential(std::string& out_credential);
void deleteCredential();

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
    state.revoked = false;
    state.access_token = "tok_" + credential.substr(0, 8) + "_session";
    state.expires_at = std::chrono::system_clock::now() + std::chrono::minutes(15);
    return true;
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
