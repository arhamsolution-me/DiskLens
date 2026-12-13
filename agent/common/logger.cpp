#include "declarations.cpp"

#include <cctype>
#include <filesystem>
#include <fstream>
#include <iostream>
#include <mutex>

namespace disklens::logger {
namespace {

std::mutex logMutex;  // heartbeat aur scan alag threads se log karenge
std::ofstream agentLog;
std::ofstream securityLog;

// Naye line characters hatata hai taake koi nakli log line na bana sake
std::string clean(std::string message) {
    for (char& c : message) {
        const unsigned char value = static_cast<unsigned char>(c);
        if (value != '\t' && std::iscntrl(value)) c = ' ';
    }
    return message;
}

void write(const char* level, const std::string& message, bool security) {
    std::lock_guard<std::mutex> lock(logMutex);
    const std::string line =
        utility::currentTimestamp() + " [" + level + "] " + clean(message);

    std::cerr << line << '\n';
    if (agentLog.is_open()) agentLog << line << std::endl;
    if (security && securityLog.is_open()) securityLog << line << std::endl;
}

}  // namespace

bool initialize(const std::string& directory) {
    std::lock_guard<std::mutex> lock(logMutex);
    if (!utility::ensureDirectory(directory)) return false;

    const std::filesystem::path base(directory);
    agentLog.close();
    securityLog.close();
    agentLog.clear();
    securityLog.clear();
    agentLog.open(base / "agent.log", std::ios::app);
    securityLog.open(base / "security.log", std::ios::app);
    return agentLog.is_open() && securityLog.is_open();
}

void logInfo(const std::string& message) { write("INFO", message, false); }
void logWarning(const std::string& message) { write("WARNING", message, false); }
void logError(const std::string& message) { write("ERROR", message, false); }
void logSecurityEvent(const std::string& message) { write("SECURITY", message, true); }

}  // namespace disklens::logger
