#include "../common/declarations.cpp"

#include <chrono>
#include <string>

namespace disklens::pairing {

struct PairingSessionState {
    std::string active_code;
    std::chrono::system_clock::time_point expires_at{};
    bool code_submitted = false;
    bool code_claimed = false;
    bool cancelled = false;
};

PairingSessionState& getPairingState() {
    static PairingSessionState state;
    return state;
}

std::string requestPairing() {
    auto& state = getPairingState();
    state.cancelled = false;
    state.code_submitted = false;
    state.code_claimed = false;
    state.active_code = generatePairingCode(6, 300);
    state.expires_at = std::chrono::system_clock::now() + std::chrono::seconds(300);
    return state.active_code;
}

bool submitPairingCode(const std::string& code, const std::string& enrollment_token) {
    auto& state = getPairingState();
    if (state.cancelled || enrollment_token.empty() || !validatePairingCode(code)) {
        return false;
    }
    if (checkExpiry(state.expires_at) || code != state.active_code) {
        return false;
    }
    state.code_submitted = true;
    return true;
}

bool verifyPairingCode() {
    const auto& state = getPairingState();
    if (state.cancelled || !state.code_submitted || checkExpiry(state.expires_at)) {
        return false;
    }
    if (!state.code_claimed) {
        logger::logWarning("Pairing: backend verification not implemented");
        return false;
    }
    return true;
}

void cancelPairing() {
    auto& state = getPairingState();
    state.cancelled = true;
    state.code_submitted = false;
    state.code_claimed = false;
    state.active_code.clear();
}

}
