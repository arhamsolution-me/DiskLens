// Puri team ke shared structs aur function declarations.
// Doosri files isay #include karti hain, is liye yahan function ki body na likhein.
// Badalne se pehle team ko batayein.
#ifndef DISKLENS_DECLARATIONS_CPP
#define DISKLENS_DECLARATIONS_CPP

#include <chrono>
#include <cstdint>
#include <string>
#include <vector>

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
    std::string scannerPath;
    std::string scannerSha256;
    std::vector<std::string> allowedScanRoots;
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
bool isLoopbackHost(const std::string& host);      // localhost / 127.0.0.1 / ::1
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
    std::string error;
};

struct RegistrationResult {
    bool success = false;
    std::string agentId;
    std::string enrollmentToken;  // Developer 2 ko dena hai; save ya log na karein
};

}  // namespace disklens

// ----- api_client.cpp / mock_api_client.cpp -----
namespace disklens::api {

bool initializeClient(const std::string& baseUrl);
bool initializeClient(const std::string& baseUrl, const std::string& caBundlePath);
void setAuthToken(const std::string& token);
std::string getBaseUrl();
std::string getCaBundlePath();
HttpResponse get(const std::string& path, const std::string& token);
HttpResponse post(const std::string& path, const std::string& body,
                  const std::string& token);
HttpResponse put(const std::string& path, const std::string& body,
                 const std::string& token);
bool handleError(const HttpResponse& response);

}  // namespace disklens::api

// ----- communication.cpp / connection_manager.cpp -----
namespace disklens::network {

struct RetryPolicy {
    std::chrono::milliseconds checkInterval{30000};
    std::chrono::milliseconds initialDelay{1000};
    std::chrono::milliseconds maxDelay{60000};
};

bool connect();
void disconnect();
bool reconnect();
bool isConnected();
HttpResponse sendMessage(const std::string& endpoint, const std::string& jsonBody);
void manageConnection(const RetryPolicy& policy = RetryPolicy{});
bool handleConnectionLoss(const RetryPolicy& policy = RetryPolicy{});
void stopConnectionManager();
void resetConnectionManager();

}  // namespace disklens::network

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

// ----- progress_reporter.cpp / error_reporter.cpp / result_reporter.cpp -----
namespace disklens::reporting {

void updateScanProgress(const ScanProgress& progress);
bool reportProgress(const std::string& token);
bool reportError(const std::string& jobId, const std::string& message,
                 const std::string& token);
bool reportScannerError(const std::string& jobId, const std::string& message,
                        const std::string& token);
bool reportScanStarted(const std::string& jobId);
bool reportResults(const std::string& jobId, const std::vector<std::string>& fileRecords);
bool reportCompleted(const std::string& jobId, const std::string& finalStatus);

}  // namespace disklens::reporting

// ----- agent.cpp -----
namespace disklens::agent {

bool initialize(const std::string& configPath, const std::string& dataDirectory);
bool start();
void stop();
bool restart();
std::string getStatus();
bool registerWithCode(const std::string& pairingCode);
AgentConfig getConfig();

}  // namespace disklens::agent

// ----- lifecycle_manager.cpp -----
namespace disklens::lifecycle {

bool startup(const std::string& configPath, const std::string& dataDirectory);
void shutdown();
void handleShutdown();      // Ctrl+C ke handlers lagata hai
bool shutdownRequested();
bool checkHealth();

}  // namespace disklens::lifecycle

// ----- security/ (Developer 2 & Developer 3) -----
namespace disklens::security {

bool isCommandAllowed(const std::string& command);
void rejectCommand(const std::string& command, const std::string& reason);
bool validateCommand(const std::string& command);

bool saveCredential(const std::string& key, const std::string& secret);
bool getCredential(const std::string& key, std::string& out_secret);
void clearCredentials();

bool checkPermission(const std::string& permission_name);
bool grantPermission(const std::string& permission_name);
void revokePermission(const std::string& permission_name);

bool validatePath(const std::string& path);
bool preventPathTraversal(const std::string& path);
bool validateScanScope(const std::string& path, const std::vector<std::string>& allowedRoots);

bool checkFileIntegrity(const std::string& filePath, const std::string& expectedSha256Hex);
bool verifyExecutable(const std::string& exePath, const std::string& expectedSha256Hex);
bool verifyPackage(const std::string& packagePath, const std::string& signaturePath,
                   const std::string& publicKeyPem);

bool validateCertificate(const std::string& url, const std::string& caBundlePath = "");
bool validateConnection(const std::string& url, const std::string& caBundlePath = "");

}  // namespace disklens::security

// ----- authentication/ (Developer 2) -----
namespace disklens::auth {

struct AgentSession {
    std::string session_id;
    std::string token_ref;
    std::chrono::system_clock::time_point expires_at{};
    bool active = false;
};

bool validateCredential(const std::string& credential);
bool authenticateAgent();
bool authenticateAgent(const std::string& enrollmentToken,
                       const std::string& agentId);
bool refreshCredential();
bool isTemporaryAuthFailure();
void revokeCredential();

bool storeCredential(const std::string& credential);
bool retrieveCredential(std::string& out_credential);
void deleteCredential();

bool createSession(const std::string& session_id, const std::string& token_ref,
                   int ttl_seconds = 900);
bool getSession(AgentSession& out_session);
void expireSession();
void logout();

}  // namespace disklens::auth

// ----- pairing/ (Developer 2) -----
namespace disklens::pairing {

enum class ApprovalStatus {
    Pending,
    Approved,
    Rejected
};

void requestApproval(const std::string& device_id);
bool approvePairing(const std::string& issued_credential);
void rejectPairing();
ApprovalStatus getApprovalStatus();

std::string generatePairingCode(int length = 6, int ttl_seconds = 300);
bool validatePairingCode(const std::string& code);
bool checkExpiry(const std::chrono::system_clock::time_point& expires_at);

std::string requestPairing();
bool submitPairingCode(const std::string& code, const std::string& enrollment_token);
bool verifyPairingCode();
void cancelPairing();

}  // namespace disklens::pairing

// ----- jobs/ (Developer 4) -----
namespace disklens::jobs {

bool createJob(const std::string& jobData);
bool startJob();
bool pauseJob(const std::string& jobId);
bool resumeJob(const std::string& jobId);
bool cancelJob(const std::string& jobId);

bool addJob(const std::string& jobId, const std::string& command,
            const std::string& path, const std::string& scanMode);
bool removeJob(const std::string& jobId);
std::string getNextJob();

bool scheduleJob(const std::string& jobId, const std::string& command,
                 const std::string& path, const std::string& scanMode,
                 const std::string& scheduledAt);
bool executeScheduledJob();

}  // namespace disklens::jobs

// ----- jobs/trash_manager.cpp -----
namespace disklens::trash {

bool pollAndHandleTrashRequest();

}  // namespace disklens::trash

// ----- scanner/ (Developer 4) -----
namespace disklens::scanner {

bool initializeScanner(const std::string& scannerExecutablePath);
bool startScan(const std::string& jobId, const std::string& path,
               const std::string& scanMode,
               bool includeHidden = true,
               bool hashDuplicates = true,
               bool ignorePackages = true);
bool pauseScan(const std::string& jobId);
bool stopScan(const std::string& jobId);
bool stopAndCollectResults(const std::string& jobId);
int getProgress(const std::string& jobId);

bool launchScanner(const std::string& executablePath,
                   const std::vector<std::string>& args);
int monitorScanner();
bool terminateScanner();
bool sendToScanner(const std::string& message);
bool receiveFromScanner(std::string& outMessage, int timeoutMs);

bool exchangeScanData(const std::string& command, const std::string& payload,
                      std::string& outResponse);
int runScannerEngineWorker();

}  // namespace disklens::scanner

#endif
