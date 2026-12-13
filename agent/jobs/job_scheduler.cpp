#include "../common/declarations.cpp"

#include <iostream>
#include <string>
#include <vector>
#include <mutex>
#include <ctime>
#include <sstream>
#include <iomanip>
#include <nlohmann/json.hpp>

namespace disklens::jobs {
namespace {

using namespace std;
using json = nlohmann::json;

// Schedules are stored in memory (lost on process exit)
struct ScheduledJob {
    string jobId;
    string command;
    string path;
    string scanMode;
    time_t scheduledTime;
    bool executing;
};

vector<ScheduledJob> scheduledJobs;
mutex schedulerMutex;

}  // namespace

bool scheduleJob(const string& jobId,
                 const string& command,
                 const string& path,
                 const string& scanMode,
                 const string& scheduledAt) {
    if (jobId.empty() || command.empty() || path.empty() ||
        scanMode.empty() || scheduledAt.empty()) {
        json errorOut = {
            {"module", "job_scheduler"},
            {"action", "scheduleJob"},
            {"status", "error"},
            {"message", "Invalid scheduling information"}
        };
        cerr << errorOut.dump() << endl;
        return false;
    }

    // Parse "YYYY-MM-DD HH:MM:SS"
    tm timeInfo = {};
    istringstream input(scheduledAt);
    input >> get_time(&timeInfo, "%Y-%m-%d %H:%M:%S");
    if (input.fail() || input.peek() != EOF) {
        json errorOut = {
            {"module", "job_scheduler"},
            {"action", "scheduleJob"},
            {"status", "error"},
            {"message", "Invalid date/time format"}
        };
        cerr << errorOut.dump() << endl;
        return false;
    }

    timeInfo.tm_isdst = -1;
    tm original = timeInfo;
    time_t scheduledTime = mktime(&timeInfo);
    if (scheduledTime == -1) {
        return false;
    }

    // Reject invalid calendar dates like Feb 30
    tm checkedTime = {};
#ifdef _WIN32
    if (localtime_s(&checkedTime, &scheduledTime) != 0) {
        return false;
    }
#else
    if (localtime_r(&scheduledTime, &checkedTime) == nullptr) {
        return false;
    }
#endif
    if (checkedTime.tm_year != original.tm_year ||
        checkedTime.tm_mon != original.tm_mon ||
        checkedTime.tm_mday != original.tm_mday ||
        checkedTime.tm_hour != original.tm_hour ||
        checkedTime.tm_min != original.tm_min ||
        checkedTime.tm_sec != original.tm_sec) {
        return false;
    }

    // Reject past date/time
    if (scheduledTime <= time(nullptr)) {
        json errorOut = {
            {"module", "job_scheduler"},
            {"action", "scheduleJob"},
            {"status", "error"},
            {"jobId", jobId},
            {"message", "Scheduled time must be in the future"}
        };
        cerr << errorOut.dump() << endl;
        return false;
    }

    lock_guard<mutex> lock(schedulerMutex);

    for (const auto& job : scheduledJobs) {
        if (job.jobId == jobId) {
            json errorOut = {
                {"module", "job_scheduler"},
                {"action", "scheduleJob"},
                {"status", "error"},
                {"jobId", jobId},
                {"message", "Duplicate scheduled job ID"}
            };
            cerr << errorOut.dump() << endl;
            return false;
        }
    }

    ScheduledJob newJob{jobId, command, path, scanMode, scheduledTime, false};
    scheduledJobs.push_back(newJob);

    json okOut = {
        {"module", "job_scheduler"},
        {"action", "scheduleJob"},
        {"status", "scheduled"},
        {"jobId", jobId},
        {"scheduledAt", scheduledAt}
    };
    cout << okOut.dump() << endl;
    return true;
}

bool executeScheduledJob() {
    vector<ScheduledJob> dueJobs;

    {
        lock_guard<mutex> lock(schedulerMutex);
        time_t currentTime = time(nullptr);

        for (auto& job : scheduledJobs) {
            if (!job.executing && job.scheduledTime <= currentTime) {
                job.executing = true;
                dueJobs.push_back(job);
            }
        }
    }

    if (dueJobs.empty()) {
        return false;
    }

    bool allSubmitted = true;

    for (const auto& job : dueJobs) {
        json jobData = {
            {"jobId", job.jobId},
            {"command", job.command},
            {"path", job.path},
            {"scanMode", job.scanMode}
        };

        bool submitted = createJob(jobData.dump());

        lock_guard<mutex> lock(schedulerMutex);
        for (auto it = scheduledJobs.begin(); it != scheduledJobs.end(); ++it) {
            if (it->jobId == job.jobId) {
                if (submitted) {
                    json okOut = {
                        {"module", "job_scheduler"},
                        {"action", "executeScheduledJob"},
                        {"status", "submitted"},
                        {"jobId", job.jobId}
                    };
                    cout << okOut.dump() << endl;
                    scheduledJobs.erase(it);
                } else {
                    it->executing = false;
                    json errOut = {
                        {"module", "job_scheduler"},
                        {"action", "executeScheduledJob"},
                        {"status", "failed"},
                        {"jobId", job.jobId}
                    };
                    cerr << errOut.dump() << endl;
                    allSubmitted = false;
                }
                break;
            }
        }
    }

    return allSubmitted;
}

}  // namespace disklens::jobs
