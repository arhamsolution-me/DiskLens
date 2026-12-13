#include "../common/declarations.cpp"

#include <iostream>
#include <string>
#include <deque>
#include <unordered_set>
#include <mutex>
#include <nlohmann/json.hpp>

namespace disklens::jobs {
namespace {

using namespace std;
using json = nlohmann::json;

struct QueueJob {
    string jobId;
    string command;
    string path;
    string scanMode;
};

deque<QueueJob> jobQueue;
unordered_set<string> queuedJobIds;
mutex queueMutex;

}  // namespace

bool addJob(const string& jobId,
            const string& command,
            const string& path,
            const string& scanMode) {
    if (jobId.empty() || command.empty() || path.empty() || scanMode.empty()) {
        json errorOut = {
            {"module", "job_queue"},
            {"action", "addJob"},
            {"status", "error"},
            {"message", "Invalid job information"}
        };
        cerr << errorOut.dump() << endl;
        return false;
    }

    lock_guard<mutex> lock(queueMutex);

    if (queuedJobIds.find(jobId) != queuedJobIds.end()) {
        json errorOut = {
            {"module", "job_queue"},
            {"action", "addJob"},
            {"status", "error"},
            {"jobId", jobId},
            {"message", "Duplicate job ID in queue"}
        };
        cerr << errorOut.dump() << endl;
        return false;
    }

    QueueJob newJob{jobId, command, path, scanMode};
    jobQueue.push_back(newJob);
    queuedJobIds.insert(jobId);

    json okOut = {
        {"module", "job_queue"},
        {"action", "addJob"},
        {"status", "queued"},
        {"jobId", jobId}
    };
    cout << okOut.dump() << endl;
    return true;
}

bool removeJob(const string& jobId) {
    if (jobId.empty()) {
        return false;
    }

    lock_guard<mutex> lock(queueMutex);

    for (auto it = jobQueue.begin(); it != jobQueue.end(); ++it) {
        if (it->jobId == jobId) {
            jobQueue.erase(it);
            queuedJobIds.erase(jobId);

            json okOut = {
                {"module", "job_queue"},
                {"action", "removeJob"},
                {"status", "removed"},
                {"jobId", jobId}
            };
            cout << okOut.dump() << endl;
            return true;
        }
    }

    json errorOut = {
        {"module", "job_queue"},
        {"action", "removeJob"},
        {"status", "not_found"},
        {"jobId", jobId}
    };
    cerr << errorOut.dump() << endl;
    return false;
}

string getNextJob() {
    lock_guard<mutex> lock(queueMutex);

    if (jobQueue.empty()) {
        return "";
    }

    QueueJob nextJob = jobQueue.front();
    jobQueue.pop_front();
    queuedJobIds.erase(nextJob.jobId);

    json jobData = {
        {"jobId", nextJob.jobId},
        {"command", nextJob.command},
        {"path", nextJob.path},
        {"scanMode", nextJob.scanMode}
    };

    cout << jobData.dump() << endl;
    return jobData.dump();
}

}  // namespace disklens::jobs
