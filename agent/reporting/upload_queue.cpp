#include "upload_queue.h"
#include "../common/declarations.cpp"
#include <filesystem>
#include <future>
#include <chrono>
#include <mutex>
#include <nlohmann/json.hpp>
#ifdef _WIN32
// Windows ships SQLite via winsqlite3.dll.
extern "C" {
struct sqlite3;
int sqlite3_open(const char*, sqlite3**);
int sqlite3_close(sqlite3*);
int sqlite3_exec(sqlite3*, const char*, int (*)(void*,int,char**,char**), void*, char**);
int sqlite3_busy_timeout(sqlite3*,int);
}
#else
#include <sqlite3.h>
#endif

namespace disklens::uploads {
using namespace std;
using json = nlohmann::json;
namespace {
using Rows = vector<vector<string>>;
using Clock = chrono::steady_clock;
mutex gate;
string quote(const string& s) {
    string out = "'";
    for (char c : s) { out += c; if (c == 39) out += c; }
    return out + "'";
}
struct Db {
    sqlite3* db = nullptr;
    Rows run(const string& sql) {
        Rows rows;
        int rc = sqlite3_exec(db, sql.c_str(), [](void* ctx,int n,char** values,char**) {
            static_cast<Rows*>(ctx)->emplace_back(values,values+n);
            return 0;
        }, &rows, nullptr);
        if (rc) throw runtime_error("Upload queue SQLite error " + to_string(rc));
        return rows;
    }
    Db() {
        auto folder = filesystem::path(utility::getAppHome()) / "data";
        filesystem::create_directories(folder);
        try {
            if (sqlite3_open((folder / "uploads.sqlite").u8string().c_str(), &db)) throw runtime_error("Upload queue unavailable");
            sqlite3_busy_timeout(db,5000);
            run("PRAGMA secure_delete=ON; CREATE TABLE IF NOT EXISTS batches(id INTEGER PRIMARY KEY,job TEXT,n INTEGER,payload TEXT);"
                "CREATE INDEX IF NOT EXISTS pending ON batches(job,id);"
                "CREATE TABLE IF NOT EXISTS finish(job TEXT PRIMARY KEY,files INTEGER,bytes INTEGER,status TEXT)");
        } catch (...) { sqlite3_close(db); throw; }
    }
    ~Db(){ sqlite3_close(db); }
};
size_t count(Db& db,const string& job,bool confirmed) {
    return stoull(db.run("SELECT coalesce(sum(n),0) FROM batches WHERE job="+quote(job)+(confirmed?" AND payload=''":""))[0][0]);
}
}
size_t queued(const string& job) {
    Db db;
    return count(db,job,false);
}
bool append(const string& job,const vector<string>& batch,size_t offset) {
    Db db;
    // Bound both the record count and the uncompressed request size for long paths.
    db.run("BEGIN IMMEDIATE");
    if (count(db,job,false) != offset) {
        db.run("ROLLBACK");
        return false;
    }
    string sql;
    json items = json::array();
    size_t bytes = 0;
    auto flush = [&] {
        if (items.empty()) return;
        sql += "INSERT INTO batches(job,n,payload) VALUES("+quote(job)+","+to_string(items.size())+","+quote(items.dump())+");";
        items.clear();
        bytes = 0;
    };
    for (const auto& rec : batch) {
        if (bytes + rec.size() > 3000000 || items.size() >= 5000) flush();
        bytes += rec.size();
        items.push_back(json::parse(rec));
    }
    flush();
    db.run(sql+"COMMIT");
    return true;
}
bool pump(const string& job,uint64_t files,uint64_t bytes,const string& terminal) {
    lock_guard<mutex> lock(gate);
    Db db;
    auto id = quote(job);
    if (!terminal.empty()) {
        if (count(db,job,false) != files) throw runtime_error("Scanner and queue totals differ");
        db.run("INSERT OR REPLACE INTO finish VALUES("+id+","+to_string(files)+","+to_string(bytes)+","+quote(terminal)+")");
    }
    auto start = Clock::now();
    size_t initial = count(db,job,true);
    size_t done = initial;
    auto progress = [&](bool retry) {
        double seconds = chrono::duration<double>(Clock::now()-start).count();
        auto rate = seconds > 0 ? static_cast<uint64_t>((done-initial)/seconds) : 0;
        json info = {{"filesScanned",files},{"bytesScanned",bytes},
                     {"upload",{{"confirmed",done},{"total",files},{"rate",rate},{"retrying",retry}}}};
        api::post("/api/jobs/"+job+"/progress",info.dump(),"");
    };
    if (!terminal.empty()) progress(false);
    for (;;) {
        auto rows = db.run("SELECT id,payload FROM batches WHERE job="+id+" AND payload<>'' ORDER BY id LIMIT 3");
        if (rows.empty()) break;
        vector<future<bool>> workers;
        for (auto& row : rows) {
            workers.push_back(async(launch::async,[&job, payload=std::move(row[1])] {
                auto page = json::parse(payload);
                vector<string> records;
                records.reserve(page.size());
                for (const auto& item : page) records.push_back(item.dump());
                return reporting::reportResults(job,records);
            }));
        }
        bool ok = true;
        for (size_t i=0;i<workers.size();++i) {
            if (workers[i].get()) db.run("UPDATE batches SET payload='' WHERE id="+to_string(stoull(rows[i][0])));
            else ok = false;
        }
        done = count(db,job,true);
        progress(!ok);
        if (!ok || terminal.empty()) return ok;
    }
    if (terminal.empty()) return true;
    if (done != files) return false;
    json final = {{"status",terminal},{"filesScanned",files},{"bytesScanned",bytes}};
    auto ack = api::post("/api/jobs/"+job+"/progress",final.dump(),"");
    if (ack.status != 200) {
        logger::logError("Finalization pending HTTP " + to_string(ack.status));
        return false;
    }
    logger::logInfo("[RESULTS] Confirmed " + to_string(done) + " records for " + job);
    db.run("BEGIN; DELETE FROM batches WHERE job="+id+"; DELETE FROM finish WHERE job="+id+"; COMMIT");
    return true;
}
void resume() {
    static auto next = Clock::time_point{};
    if (Clock::now() < next) return;
    next = Clock::now()+chrono::seconds(30);
    try {
        Db db;
        for (auto& row : db.run("SELECT job,files,bytes,status FROM finish")) {
            if (!utility::isSafeId(row[0])) continue;
            auto response = api::get("/api/agents/jobs/"+row[0]+"/status","");
            if (response.status != 200) continue;
            auto status = json::parse(response.body).value("status","");
            if (status=="completed" || status=="failed") {
                auto id=quote(row[0]);
                db.run("BEGIN; DELETE FROM batches WHERE job="+id+"; DELETE FROM finish WHERE job="+id+"; COMMIT");
            } else if (status=="running" || status=="claimed" || status=="cancelled") {
                pump(row[0],stoull(row[1]),stoull(row[2]),status=="cancelled"?"cancelled":row[3]);
            }
        }
    } catch (const exception&) { logger::logError("Could not resume pending uploads"); }
}
}
