#include "../common/constants.cpp"
#include "../common/declarations.cpp"

#include <nlohmann/json.hpp>

#include <filesystem>
#include <fstream>

namespace disklens::registration {
namespace {

using Json = nlohmann::json;

std::string savedFile(const std::string& dataDirectory) {
    return (std::filesystem::path(dataDirectory) / "registration.json").string();
}

// JSON object se text nikalta hai, na ho to khaali
std::string textField(const Json& data, const char* key) {
    if (!data.is_object() || !data.contains(key) || !data[key].is_string()) return "";
    return data[key].get<std::string>();
}

}  // namespace

bool checkRegistration(const std::string& dataDirectory, std::string& agentId) {
    std::ifstream file(savedFile(dataDirectory));
    if (!file) return false;

    const Json data = Json::parse(file, nullptr, false);
    const std::string id = textField(data, "agentId");
    if (!utility::isSafeId(id)) {
        logger::logWarning("Registration: saved file is damaged");
        return false;
    }
    agentId = id;
    return true;
}

bool verifyRegistration(const HttpResponse& response, RegistrationResult& result) {
    result = RegistrationResult{};
    if (response.status != 200 && response.status != 201) {
        logger::logError("Registration: server status " +
                         std::to_string(response.status));
        return false;
    }

    const Json data = Json::parse(response.body, nullptr, false);
    const std::string agentId = textField(data, "agentId");
    const std::string token = textField(data, "enrollmentToken");
    if (!utility::isSafeId(agentId) || token.empty()) {
        logger::logError("Registration: server reply is incomplete");
        return false;
    }

    result.success = true;
    result.agentId = agentId;
    result.enrollmentToken = token;
    return true;
}

RegistrationResult registerDevice(const DeviceInfo& info,
                                  const std::string& pairingCode,
                                  const std::string& dataDirectory) {
    RegistrationResult result;
    if (info.installationId.empty() || pairingCode.empty()) {
        logger::logError("Registration: installation ID or pairing code missing");
        return result;
    }

    const Json request = {{"deviceName", info.deviceName},
                          {"osName", info.osName},
                          {"installationId", info.installationId},
                          {"agentVersion", constants::APP_VERSION},
                          {"pairingCode", pairingCode}};
    // replace = ghair UTF-8 naam par crash ke bajaye nishan laga deta hai
    const std::string body =
        request.dump(-1, ' ', false, Json::error_handler_t::replace);

    const HttpResponse response = api::post("/api/agents/register", body, "");
    if (!verifyRegistration(response, result)) return result;

    if (!auth::authenticateAgent(result.enrollmentToken, result.agentId)) {
        return RegistrationResult{};
    }

    // Sirf agentId save hota hai, token nahi
    std::ofstream file(savedFile(dataDirectory), std::ios::trunc);
    file << Json{{"agentId", result.agentId}}.dump(4) << '\n';
    file.close();
    if (!file) {
        logger::logError("Registration: cannot save registration");
        return RegistrationResult{};
    }

    logger::logInfo("Registration: device registered");
    return result;
}

}  // namespace disklens::registration
