// Fixed aur default values sirf yahan rakhein. Isay #include kiya jata hai.
#ifndef DISKLENS_CONSTANTS_CPP
#define DISKLENS_CONSTANTS_CPP

namespace disklens::constants {

inline constexpr const char* APP_NAME = "DiskLens Agent";
inline constexpr const char* APP_VERSION = "0.1.0";

inline constexpr const char* DEFAULT_BACKEND_URL = "https://localhost:3000";
inline constexpr const char* DEFAULT_CONFIG_PATH = "config/agent.json";
inline constexpr const char* DEFAULT_LOG_DIR = "logs";
inline constexpr const char* DEFAULT_DATA_DIR = "data";

inline constexpr int DEFAULT_HEARTBEAT_SECONDS = 30;
inline constexpr int MIN_HEARTBEAT_SECONDS = 5;
inline constexpr int MAX_HEARTBEAT_SECONDS = 3600;
inline constexpr int PROGRESS_REPORT_SECONDS = 3;
inline constexpr int HEALTH_CHECK_SECONDS = 60;
inline constexpr int JOB_POLL_SECONDS = 5;

}  // namespace disklens::constants

#endif
