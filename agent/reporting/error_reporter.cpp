#include "../common/declarations.cpp"

#include <nlohmann/json.hpp>

namespace disklens::reporting {
namespace {

using Json = nlohmann::json;

bool send(const std::string& type, const std::string& jobId,
          const std::string& message, const std::string& token) {
    logger::logError(type + " error: " + message);  // local record hamesha

    if (jobId.empty()) return true;  // job nahi to sirf log
    if (!utility::isSafeId(jobId)) {
        logger::logSecurityEvent("Rejected unsafe job ID in error report");
        return false;
    }

    const Json body = {{"type", type}, {"message", message}};
    const HttpResponse response = api::post(
        "/api/jobs/" + jobId + "/error",
        body.dump(-1, ' ', false, Json::error_handler_t::replace), token);

    const bool ok = response.status >= 200 && response.status < 300;
    if (!ok) logger::logWarning("Error report could not be sent");
    return ok;
}

}  // namespace

bool reportError(const std::string& jobId, const std::string& message,
                 const std::string& token) {
    return send("agent", jobId, message, token);
}

bool reportScannerError(const std::string& jobId, const std::string& message,
                        const std::string& token) {
    return send("scanner", jobId, message, token);
}

}  // namespace disklens::reporting
