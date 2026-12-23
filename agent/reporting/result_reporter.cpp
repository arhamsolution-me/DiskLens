#include "../common/declarations.cpp"

#include <iostream>
#include <string>
#include <vector>
#include <deque>
#include <mutex>
#include <chrono>
#include <algorithm>
#include <cctype>
#include <nlohmann/json.hpp>

namespace disklens::reporting {
namespace {

using namespace std;
using json = nlohmann::json;

struct PendingReport {
    string jobId;
    string endpoint;
    string payload;
    int retryCount = 0;
    long long delayMs = 500;
    chrono::steady_clock::time_point nextRetryAt{};
};

deque<PendingReport> pendingReports;
mutex reporterMutex;

bool postJson(const string& endpoint, const string& payload) {
    const HttpResponse resp = api::post(endpoint, payload, "");
    return resp.status >= 200 && resp.status < 300;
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

    lock_guard<mutex> lock(reporterMutex);

    if (!postJson(endpoint, payload)) {
        PendingReport item{
            jobId, endpoint, payload, 1, 1000,
            chrono::steady_clock::now() + chrono::milliseconds(1000)
        };
        pendingReports.push_back(item);
        reportError(jobId, "Failed to report scan started; queued for retry", "");
        cerr << json({{"module", "result_reporter"}, {"action", "reportScanStarted"}, {"status", "queued_retry"}, {"jobId", jobId}}).dump() << endl;
        return false;
    }

    cout << "[SCAN] Reported start for job " << jobId << endl;
    return true;
}

bool reportResults(const string& jobId, const vector<string>& fileRecords) {
    if (jobId.empty()) {
        return false;
    }

    json filesArray = json::array();

    for (const auto& rec : fileRecords) {
        string lower = rec;
        transform(lower.begin(), lower.end(), lower.begin(), [](unsigned char ch) {
            return static_cast<char>(tolower(ch));
        });

        // Never send file contents or tokens/credentials
        if (lower.find("\"content\"") != string::npos ||
            lower.find("\"filecontent\"") != string::npos ||
            lower.find("\"rawbytes\"") != string::npos ||
            lower.find("\"token\"") != string::npos ||
            lower.find("\"credential\"") != string::npos ||
            lower.find("content=") != string::npos) {
            reportError(jobId, "Blocked disallowed content or credential field in scan results", "");
            return false;
        }

        // Extract only safe metadata fields when JSON is passed
        try {
            json parsed = json::parse(rec);
            if (parsed.is_object()) {
                json safeItem = json::object();
                if (parsed.contains("name")) safeItem["name"] = parsed["name"];
                if (parsed.contains("path")) safeItem["path"] = parsed["path"];
                if (parsed.contains("extension")) safeItem["extension"] = parsed["extension"];
                if (parsed.contains("size")) safeItem["size"] = parsed["size"];
                if (parsed.contains("lastModified")) safeItem["lastModified"] = parsed["lastModified"];
                if (parsed.contains("hash")) safeItem["hash"] = parsed["hash"];
                if (parsed.contains("isDuplicate")) safeItem["isDuplicate"] = parsed["isDuplicate"];
                if (parsed.contains("duplicateGroup")) safeItem["duplicateGroup"] = parsed["duplicateGroup"];
                if (parsed.contains("duplicateCount")) safeItem["duplicateCount"] = parsed["duplicateCount"];
                filesArray.push_back(safeItem);
            } else {
                filesArray.push_back(parsed);
            }
        } catch (...) {
            filesArray.push_back(rec);
        }
    }

    string endpoint = "/api/jobs/" + jobId + "/results";
    constexpr size_t kMaxResultsBatchSize = 500;

    lock_guard<mutex> lock(reporterMutex);

    // Retry any pending unsent reports that are due
    auto now = chrono::steady_clock::now();
    deque<PendingReport> remaining;
    while (!pendingReports.empty()) {
        PendingReport pending = pendingReports.front();
        pendingReports.pop_front();
        if (now >= pending.nextRetryAt && postJson(pending.endpoint, pending.payload)) {
            continue;
        }
        if (now >= pending.nextRetryAt) {
            pending.retryCount++;
            pending.delayMs = min(30000LL, 500LL * (1LL << min(pending.retryCount, 6)));
            pending.nextRetryAt = now + chrono::milliseconds(pending.delayMs);
        }
        remaining.push_back(pending);
    }
    pendingReports = move(remaining);

    // Backend enforces MAX_RESULTS_BATCH_SIZE = 500 per request
    bool allSent = true;
    const size_t total = filesArray.size();
    for (size_t offset = 0; offset == 0 || offset < total; offset += kMaxResultsBatchSize) {
        json batchFiles = json::array();
        const size_t end = min(total, offset + kMaxResultsBatchSize);
        for (size_t i = offset; i < end; ++i) {
            batchFiles.push_back(filesArray[i]);
        }

        json body = {
            {"jobId", jobId},
            {"files", batchFiles}
        };
        string payload = body.dump();

        if (!postJson(endpoint, payload)) {
            PendingReport item{
                jobId, endpoint, payload, 1, 1000,
                chrono::steady_clock::now() + chrono::milliseconds(1000)
            };
            pendingReports.push_back(item);
            reportError(jobId, "Failed to post scan results; queued for retry", "");
            cerr << json({{"module", "result_reporter"}, {"action", "reportResults"}, {"status", "queued_retry"}, {"jobId", jobId}}).dump() << endl;
            allSent = false;
        } else {
            cout << "[RESULTS] Uploaded " << batchFiles.size() << " file record(s) for job " << jobId << endl;
        }
        if (total == 0) break;
    }

    return allSent;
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

    lock_guard<mutex> lock(reporterMutex);

    // Flush any pending unsent reports before reporting completion
    auto now = chrono::steady_clock::now();
    deque<PendingReport> remaining;
    while (!pendingReports.empty()) {
        PendingReport pending = pendingReports.front();
        pendingReports.pop_front();
        if (now >= pending.nextRetryAt && postJson(pending.endpoint, pending.payload)) {
            continue;
        }
        if (now >= pending.nextRetryAt) {
            pending.retryCount++;
            pending.delayMs = min(30000LL, 500LL * (1LL << min(pending.retryCount, 6)));
            pending.nextRetryAt = now + chrono::milliseconds(pending.delayMs);
        }
        remaining.push_back(pending);
    }
    pendingReports = move(remaining);

    if (!postJson(endpoint, payload)) {
        PendingReport item{
            jobId, endpoint, payload, 1, 1000,
            chrono::steady_clock::now() + chrono::milliseconds(1000)
        };
        pendingReports.push_back(item);
        reportError(jobId, "Failed to report job completion; queued for retry", "");
        cerr << json({{"module", "result_reporter"}, {"action", "reportCompleted"}, {"status", "queued_retry"}, {"jobId", jobId}}).dump() << endl;
        return false;
    }

    cout << "[SCAN] Job " << jobId << " -> " << status << " (" << progressValue << "%)" << endl;
    return true;
}

}  // namespace disklens::reporting
