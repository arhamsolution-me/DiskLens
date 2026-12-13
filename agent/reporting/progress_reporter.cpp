#include "../common/constants.cpp"
#include "../common/declarations.cpp"

#include <nlohmann/json.hpp>

#include <algorithm>
#include <chrono>
#include <mutex>

namespace disklens::reporting {
namespace {

using Clock = std::chrono::steady_clock;

std::mutex progressMutex;
ScanProgress latest;
std::string lastSentJob;
Clock::time_point lastSentTime;

}  // namespace

void updateScanProgress(const ScanProgress& progress) {
    std::lock_guard<std::mutex> lock(progressMutex);
    latest = progress;
    latest.percent = std::clamp(latest.percent, 0, 100);
}

// true = bhej diya, ya abhi bhejne ka waqt nahi. false = masla
bool reportProgress(const std::string& token) {
    ScanProgress progress;
    {
        std::lock_guard<std::mutex> lock(progressMutex);
        if (!utility::isSafeId(latest.jobId)) return false;

        const auto now = Clock::now();
        const auto wait = std::chrono::seconds(constants::PROGRESS_REPORT_SECONDS);
        // 100% foran jata hai, baqi updates waqfe se
        if (latest.jobId == lastSentJob && latest.percent < 100 &&
            now - lastSentTime < wait) {
            return true;
        }
        lastSentJob = latest.jobId;
        lastSentTime = now;
        progress = latest;
    }

    const nlohmann::json body = {{"filesScanned", progress.filesScanned},
                                 {"bytesScanned", progress.bytesScanned},
                                 {"percent", progress.percent}};
    const HttpResponse response =
        api::post("/api/jobs/" + progress.jobId + "/progress", body.dump(), token);

    const bool ok = response.status >= 200 && response.status < 300;
    if (!ok) logger::logWarning("Progress: could not send update");
    return ok;
}

}  // namespace disklens::reporting
