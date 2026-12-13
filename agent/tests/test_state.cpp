#include "../common/declarations.cpp"

#include <cassert>
#include <iostream>

using namespace disklens;

int main() {
    state::setState(AgentState::Unregistered);
    assert(state::getState() == AgentState::Unregistered);
    assert(!state::isRegistered());
    assert(!state::isPaired());
    assert(!state::isAuthenticated());

    state::setState(AgentState::Registered);
    assert(state::getState() == AgentState::Registered);
    assert(state::isRegistered());
    assert(!state::isPaired());
    assert(!state::isAuthenticated());

    state::setState(AgentState::Paired);
    assert(state::getState() == AgentState::Paired);
    assert(state::isRegistered());
    assert(state::isPaired());
    assert(!state::isAuthenticated());

    state::setState(AgentState::Authenticated);
    assert(state::getState() == AgentState::Authenticated);
    assert(state::isRegistered());
    assert(state::isPaired());
    assert(state::isAuthenticated());

    // Stopping clears authentication while remembering registration/pairing
    state::setState(AgentState::Stopped);
    assert(state::getState() == AgentState::Stopped);
    assert(state::isRegistered());
    assert(state::isPaired());
    assert(!state::isAuthenticated());

    std::cout << "All state tests passed" << std::endl;
    return 0;
}
