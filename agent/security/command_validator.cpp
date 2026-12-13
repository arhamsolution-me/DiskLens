#include "../common/declarations.cpp"

#include <string>
#include <unordered_set>

namespace disklens::security {

bool isCommandAllowed(const std::string& command) {
    static const std::unordered_set<std::string> allowed_commands = {
        "QUICK_SCAN",
        "CUSTOM_SCAN",
        "PAUSE_SCAN",
        "RESUME_SCAN",
        "CANCEL_SCAN",
        "GET_STATUS"
    };
    return allowed_commands.find(command) != allowed_commands.end();
}

void rejectCommand(const std::string& command, const std::string& reason) {
    logger::logSecurityEvent("Rejected command '" + command + "': " + reason);
}

bool validateCommand(const std::string& command) {
    if (command.empty() || !isCommandAllowed(command)) {
        rejectCommand(command, "Command not in allow-list");
        return false;
    }
    return true;
}

}
