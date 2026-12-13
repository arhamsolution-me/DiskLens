#pragma once
// Declarations of functions implemented by other developers; Developer 3 calls them.
// Keep these signatures in sync with their implementations (or include the shared
// declarations header from Developer 1 here instead).
#include <string>

// Developer 1 - common/logger.cpp
void logInfo(const std::string& message);
void logWarning(const std::string& message);
void logError(const std::string& message);
void logSecurityEvent(const std::string& message);

// Developer 1 - network/heartbeat.cpp (true = backend is reachable)
bool checkServerStatus();
