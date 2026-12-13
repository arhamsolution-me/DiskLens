#include <chrono>
#include <string>

namespace disklens::auth {

struct AgentSession {
    std::string session_id;
    std::string token_ref;
    std::chrono::system_clock::time_point expires_at{};
    bool active = false;
};

AgentSession& getCurrentSession() {
    static AgentSession session;
    return session;
}

bool createSession(const std::string& session_id, const std::string& token_ref, int ttl_seconds = 900) {
    if (session_id.empty() || token_ref.empty() || ttl_seconds <= 0) {
        return false;
    }
    auto& session = getCurrentSession();
    session.session_id = session_id;
    session.token_ref = token_ref;
    session.expires_at = std::chrono::system_clock::now() + std::chrono::seconds(ttl_seconds);
    session.active = true;
    return true;
}

bool getSession(AgentSession& out_session) {
    const auto& session = getCurrentSession();
    if (!session.active || std::chrono::system_clock::now() >= session.expires_at) {
        return false;
    }
    out_session = session;
    return true;
}

void expireSession() {
    auto& session = getCurrentSession();
    session.active = false;
    session.token_ref.clear();
}

void logout() {
    auto& session = getCurrentSession();
    session.active = false;
    session.session_id.clear();
    session.token_ref.clear();
}

}
