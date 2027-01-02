#include "../common/declarations.cpp"

#include <iostream>
#include <string>
#include <vector>
#include <thread>
#include <chrono>
#include <algorithm>
#include <cctype>
#include <nlohmann/json.hpp>

namespace disklens::reporting {
namespace {

using namespace std;
using json = nlohmann::json;

bool postJson(const string& endpoint, const string& payload, int expected = -1) {
    bool refreshed = false;
    for (int attempt = 0; attempt < 4; ++attempt) {
        const auto resp = api::post(endpoint, payload, "");
        if (resp.status >= 200 && resp.status < 300) {
            if (expected < 0) return true;
            const auto ack = json::parse(resp.body, nullptr, false);
            if (ack.is_object() && ack.contains("accepted") && ack["accepted"] == expected) return true;
            logger::logError("Missing or incomplete result acknowledgement");
            return false;
        }
        logger::logError("Scan report " + endpoint + " attempt " + to_string(attempt + 1)
                         + " HTTP " + to_string(resp.status));
        if (attempt == 3) break;
        if (resp.status == 401 && !refreshed && auth::authenticateAgent()) {
            refreshed = true;
            continue;
        }
        if (resp.status != 0 && resp.status != 408 && resp.status != 429 && resp.status < 500) break;
        this_thread::sleep_for(chrono::seconds(1 << attempt));
    }
    return false;
}

}  // namespace

bool reportScanStarted(const string& jobId) {
    if (jobId.empty()) {
        return false;
    }

    string endpoint = "/api/jobs/" + jobId + "/progress";
    json body = {
        {"jobId", jobId},
        {"status", "started"},
        {"progress", 0}
    };
    string payload = body.dump();

    if (!postJson(endpoint, payload)) return false;

    cout << "[SCAN] Reported start for job " << jobId << endl;
    return true;
}

bool reportResults(const string& jobId, const vector<string>& fileRecords) {
    if (jobId.empty()) {
        return false;
    }

    // Keep each database transaction small enough for low-compute deployments.
    // The queue retains the original page until every sub-batch is acknowledged.
    constexpr size_t limit = 1000;
    const string endpoint = "/api/jobs/" + jobId + "/results";
    for (size_t offset = 0; offset < fileRecords.size(); offset += limit) {
        json body = {{"jobId", jobId}, {"files", json::array()}};
        auto& files = body["files"];
        for (size_t i = offset; i < min(offset + limit, fileRecords.size()); ++i) {
            auto item = json::parse(fileRecords[i], nullptr, false);
            if (!item.is_object()) return false;
            // Check field names only. A filename such as "token" is valid metadata.
            for (auto it = item.begin(); it != item.end(); ++it) {
                const auto& key = it.key();
                if (!it.value().is_primitive() ||
                    (key != "name" && key != "path" && key != "extension" &&
                     key != "size" && key != "lastModified" && key != "hash" &&
                     key != "isDuplicate" && key != "duplicateGroup" && key != "duplicateCount")) {
                    logger::logError("Invalid result metadata field");
                    return false;
                }
            }
            files.push_back(std::move(item));
        }
        const auto started = chrono::steady_clock::now();
        if (!postJson(endpoint, body.dump(), static_cast<int>(files.size()))) return false;
        const auto elapsed = chrono::duration_cast<chrono::milliseconds>(
            chrono::steady_clock::now() - started).count();
        logger::logInfo("[RESULTS] Uploaded " + to_string(files.size()) + " records in "
                        + to_string(elapsed) + " ms for " + jobId);
    }
    return true;
}

bool reportCompleted(const string& jobId, const string& finalStatus) {
    if (jobId.empty()) {
        return false;
    }

    string status = finalStatus.empty() ? "completed" : finalStatus;
    transform(status.begin(), status.end(), status.begin(), [](unsigned char ch) {
        return static_cast<char>(tolower(ch));
    });

    if (status != "completed" && status != "failed" && status != "cancelled") {
        return false;
    }

    string endpoint = "/api/jobs/" + jobId + "/progress";
    int progressValue = (status == "completed") ? 100 : -1;
    json body = {
        {"jobId", jobId},
        {"status", status},
        {"progress", progressValue}
    };
    string payload = body.dump();

    if (!postJson(endpoint, payload)) return false;

    cout << "[SCAN] Job " << jobId << " -> " << status << " (" << progressValue << "%)" << endl;
    return true;
}

}  // namespace disklens::reporting
