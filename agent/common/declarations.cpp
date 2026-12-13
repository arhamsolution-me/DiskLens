// Puri team ke shared structs aur function declarations.
// Doosri files isay #include karti hain, is liye yahan function ki body na likhein.
// Badalne se pehle team ko batayein.
#ifndef DISKLENS_DECLARATIONS_CPP
#define DISKLENS_DECLARATIONS_CPP

#include <cstdint>
#include <string>

namespace disklens {

enum class AgentState {
    Stopped,
    Starting,
    Unregistered,
    Registered,
    Paired,
    Authenticated,
    ShuttingDown
};

struct AgentConfig {
    std::string backendUrl;
    int heartbeatIntervalSeconds = 0;
    std::string logDirectory;
};

struct DeviceInfo {
    std::string deviceName;
    std::string osName;
    std::string installationId;
};

// Developer 4 ka code ye bharega, progress_reporter bhejega
struct ScanProgress {
    std::string jobId;
    std::uint64_t filesScanned = 0;
    std::uint64_t bytesScanned = 0;
    int percent = 0;
};

}  // namespace disklens

// ----- utility.cpp -----
namespace disklens::utility {

std::string trim(const std::string& text);        // aage peeche ki spaces hatata hai
std::string toLower(std::string text);            // chhote huroof
std::string currentTimestamp();                   // "2026-12-13 14:05:09"
bool fileExists(const std::string& path);         // sirf file, folder nahi
bool ensureDirectory(const std::string& path);    // folder na ho to banata hai
bool isSafeId(const std::string& id);              // URL mein lagane layaq ID
std::string getAppHome();                         // DISKLENS_HOME ya OS ka default folder
std::string resolveAppPath(const std::string& path);
std::string getOsName();                          // "Windows", "Linux" ya "Unknown"

}  // namespace disklens::utility

// ----- logger.cpp -----
namespace disklens::logger {

// Program ke shuru mein ek dafa. false = log folder/file nahi khul saki.
bool initialize(const std::string& directory);

void logInfo(const std::string& message);
void logWarning(const std::string& message);
void logError(const std::string& message);
void logSecurityEvent(const std::string& message);  // security.log mein bhi

// Tokens ya credentials kabhi log na karein.

}  // namespace disklens::logger

// ----- core/config_manager.cpp -----
namespace disklens::config {

// false = masla hai (wajah log mein). Fail hone par config nahi badalta.
bool loadConfig(const std::string& path, AgentConfig& config);
bool saveConfig(const std::string& path, const AgentConfig& config);
bool validateConfig(const AgentConfig& config);
bool resetConfig(const std::string& path, AgentConfig& config);

}  // namespace disklens::config

// ----- agent_state.cpp -----
namespace disklens::state {

void setState(AgentState newState);
AgentState getState();
bool isRegistered();
bool isPaired();
bool isAuthenticated();

}  // namespace disklens::state

// Server ka jawab. status 0 = server tak pohanch hi nahi sake
namespace disklens {

struct HttpResponse {
    int status = 0;
    std::string body;
};

struct RegistrationResult {
    bool success = false;
    std::string agentId;
    std::string enrollmentToken;  // Developer 2 ko dena hai; save ya log na karein
};

}  // namespace disklens

// ----- api_client.cpp (Developer 3) - PROPOSED, un se confirm karein -----
namespace disklens::api {

bool initializeClient(const std::string& baseUrl);
HttpResponse get(const std::string& path, const std::string& token);
HttpResponse post(const std::string& path, const std::string& body,
                  const std::string& token);

}  // namespace disklens::api

// ----- device_info.cpp -----
namespace disklens::device {

std::string generateInstallationId();
DeviceInfo getDeviceInfo(const std::string& dataDirectory);  // ID khaali = fail

}  // namespace disklens::device

// ----- registration.cpp -----
namespace disklens::registration {

bool checkRegistration(const std::string& dataDirectory, std::string& agentId);
bool verifyRegistration(const HttpResponse& response, RegistrationResult& result);
RegistrationResult registerDevice(const DeviceInfo& info,
                                  const std::string& pairingCode,
                                  const std::string& dataDirectory);

}  // namespace disklens::registration

// ----- heartbeat.cpp -----
namespace disklens::heartbeat {

void startHeartbeat(int intervalSeconds, const std::string& agentId);
void stopHeartbeat();
bool isRunning();
void setAccessToken(const std::string& token);  // Developer 2 dega
bool sendHeartbeat();
bool checkServerStatus();  // pichli request par server ne jawab diya?

}  // namespace disklens::heartbeat

// ----- progress_reporter.cpp / error_reporter.cpp -----
namespace disklens::reporting {

void updateScanProgress(const ScanProgress& progress);
bool reportProgress(const std::string& token);
bool reportError(const std::string& jobId, const std::string& message,
                 const std::string& token);
bool reportScannerError(const std::string& jobId, const std::string& message,
                        const std::string& token);

}  // namespace disklens::reporting

// ----- agent.cpp -----
namespace disklens::agent {

bool initialize(const std::string& configPath, const std::string& dataDirectory);
bool start();
void stop();
bool restart();
std::string getStatus();
bool registerWithCode(const std::string& pairingCode);

}  // namespace disklens::agent

// ----- lifecycle_manager.cpp -----
namespace disklens::lifecycle {

bool startup(const std::string& configPath, const std::string& dataDirectory);
void shutdown();
void handleShutdown();      // Ctrl+C ke handlers lagata hai
bool shutdownRequested();
bool checkHealth();

}  // namespace disklens::lifecycle

#endif
