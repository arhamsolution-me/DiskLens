#include "../common/declarations.cpp"

#include <mutex>

namespace disklens::state {
namespace {

std::mutex stateMutex;  // kai threads state parh aur badal sakte hain
AgentState current = AgentState::Stopped;
bool registered = false;
bool paired = false;
bool authenticated = false;

}  // namespace

void setState(AgentState newState) {
    std::lock_guard<std::mutex> lock(stateMutex);
    current = newState;

    switch (newState) {
        case AgentState::Unregistered:
            registered = paired = authenticated = false;
            break;
        case AgentState::Registered:  // pairing khatam ho to bhi yahan aate hain
            registered = true;
            paired = authenticated = false;
            break;
        case AgentState::Paired:
            registered = paired = true;
            authenticated = false;
            break;
        case AgentState::Authenticated:
            registered = paired = authenticated = true;
            break;
        case AgentState::Stopped:
        case AgentState::Starting:
        case AgentState::ShuttingDown:
            authenticated = false;  // session khatam, registration yaad rehti hai
            break;
    }
}

AgentState getState() {
    std::lock_guard<std::mutex> lock(stateMutex);
    return current;
}

bool isRegistered() {
    std::lock_guard<std::mutex> lock(stateMutex);
    return registered;
}

bool isPaired() {
    std::lock_guard<std::mutex> lock(stateMutex);
    return paired;
}

bool isAuthenticated() {
    std::lock_guard<std::mutex> lock(stateMutex);
    return authenticated;
}

}  // namespace disklens::state
