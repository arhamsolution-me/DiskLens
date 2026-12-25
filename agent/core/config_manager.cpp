#include "../common/constants.cpp"
#include "../common/declarations.cpp"

#include <nlohmann/json.hpp>

#include <cstdint>
#include <filesystem>
#include <fstream>

namespace disklens::config {
namespace {

using Json = nlohmann::json;

AgentConfig defaultConfig() {
    AgentConfig config;
    config.backendUrl = constants::DEFAULT_BACKEND_URL;
    config.heartbeatIntervalSeconds = constants::DEFAULT_HEARTBEAT_SECONDS;
    config.logDirectory = constants::DEFAULT_LOG_DIR;
    return config;
}

bool isValidInterval(std::int64_t seconds) {
    return seconds >= constants::MIN_HEARTBEAT_SECONDS &&
           seconds <= constants::MAX_HEARTBEAT_SECONDS;
}

}  // namespace

bool validateConfig(const AgentConfig& config) {
    const std::string url = utility::trim(config.backendUrl);
    const std::string httpsPrefix = "https://";
    const std::string httpPrefix = "http://";

    // Sirf HTTPS, taake data raaste mein khula na jaye. Sirf localhost par
    // http:// ki ijazat hai (local development ke liye).
    bool valid = false;
    if (url.rfind(httpsPrefix, 0) == 0) {
        valid = url.size() > httpsPrefix.size() && url[httpsPrefix.size()] != '/';
    } else if (url.rfind(httpPrefix, 0) == 0) {
        const std::string rest = url.substr(httpPrefix.size());
        size_t hostEnd = rest.find('/');
        const size_t colon = rest.find(':');
        if (colon != std::string::npos &&
            (hostEnd == std::string::npos || colon < hostEnd)) {
            hostEnd = colon;
        }
        valid = utility::isLoopbackHost(rest.substr(0, hostEnd));
    }
    if (!valid || url.find_first_of(" \t\r\n") != std::string::npos) {
        logger::logError(
            "Config: backendUrl must be an https:// address "
            "(http:// is only allowed for localhost)");
        return false;
    }
    if (!isValidInterval(config.heartbeatIntervalSeconds)) {
        logger::logError("Config: heartbeatIntervalSeconds must be 5 to 3600");
        return false;
    }
    if (utility::trim(config.logDirectory).empty()) {
        logger::logError("Config: logDirectory is empty");
        return false;
    }
    return true;
}

bool saveConfig(const std::string& path, const AgentConfig& config) {
    if (!validateConfig(config)) return false;

    const auto folder = std::filesystem::path(path).parent_path();
    if (!folder.empty() && !utility::ensureDirectory(folder.string())) {
        logger::logError("Config: cannot create folder for " + path);
        return false;
    }

    try {
        const Json data = {
            {"backendUrl", config.backendUrl},
            {"heartbeatIntervalSeconds", config.heartbeatIntervalSeconds},
            {"logDirectory", config.logDirectory},
            {"scannerPath", config.scannerPath},
            {"scannerSha256", config.scannerSha256},
            {"allowedScanRoots", config.allowedScanRoots}};
        const std::string text = data.dump(4);

        std::ofstream file(path, std::ios::trunc);
        file << text << '\n';
        file.close();
        if (!file) {
            logger::logError("Config: cannot write " + path);
            return false;
        }
    } catch (const Json::exception&) {
        logger::logError("Config: settings contain invalid text");
        return false;
    }
    return true;
}

bool resetConfig(const std::string& path, AgentConfig& config) {
    const AgentConfig defaults = defaultConfig();
    if (!saveConfig(path, defaults)) return false;
    config = defaults;
    logger::logInfo("Config: default settings restored");
    return true;
}

bool loadConfig(const std::string& path, AgentConfig& config) {
    std::error_code error;
    const bool exists = std::filesystem::exists(path, error);
    if (error) {
        logger::logError("Config: cannot access " + path);
        return false;
    }
    if (!exists) {
        logger::logWarning("Config: file not found, creating defaults");
        return resetConfig(path, config);
    }

    std::ifstream file(path);
    if (!file) {
        logger::logError("Config: cannot open " + path);
        return false;
    }

    // false = exception ke bajaye "discarded" value milti hai
    const Json data = Json::parse(file, nullptr, false);
    if (data.is_discarded() || !data.is_object()) {
        logger::logError("Config: invalid JSON in " + path);
        return false;
    }

    AgentConfig loaded = defaultConfig();  // jo key na ho us ki default value

    if (data.contains("backendUrl")) {
        if (!data["backendUrl"].is_string()) {
            logger::logError("Config: backendUrl must be text");
            return false;
        }
        loaded.backendUrl = utility::trim(data["backendUrl"].get<std::string>());
    }
    if (data.contains("heartbeatIntervalSeconds")) {
        const Json& value = data["heartbeatIntervalSeconds"];
        // int mein badalne se pehle range check, warna bari value badal sakti hai
        if (!value.is_number_integer() || !isValidInterval(value.get<std::int64_t>())) {
            logger::logError("Config: heartbeatIntervalSeconds must be 5 to 3600");
            return false;
        }
        loaded.heartbeatIntervalSeconds = value.get<int>();
    }
    if (data.contains("logDirectory")) {
        if (!data["logDirectory"].is_string()) {
            logger::logError("Config: logDirectory must be text");
            return false;
        }
        loaded.logDirectory = data["logDirectory"].get<std::string>();
    }
    if (data.contains("scannerPath")) {
        if (!data["scannerPath"].is_string()) {
            logger::logError("Config: scannerPath must be text");
            return false;
        }
        loaded.scannerPath = utility::trim(data["scannerPath"].get<std::string>());
    }
    if (data.contains("scannerSha256")) {
        if (!data["scannerSha256"].is_string()) {
            logger::logError("Config: scannerSha256 must be text");
            return false;
        }
        loaded.scannerSha256 = utility::trim(data["scannerSha256"].get<std::string>());
    }
    if (data.contains("allowedScanRoots")) {
        if (!data["allowedScanRoots"].is_array()) {
            logger::logError("Config: allowedScanRoots must be an array");
            return false;
        }
        for (const auto& item : data["allowedScanRoots"]) {
            if (!item.is_string()) {
                logger::logError("Config: allowedScanRoots entries must be text");
                return false;
            }
            const std::string root = utility::trim(item.get<std::string>());
            if (!root.empty()) {
                loaded.allowedScanRoots.push_back(root);
            }
        }
    }

    if (!validateConfig(loaded)) return false;
    config = loaded;
    return true;
}

}  // namespace disklens::config
