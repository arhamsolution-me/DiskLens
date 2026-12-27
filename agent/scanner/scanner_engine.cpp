// DiskLens Scanner Engine
// Traverses target directories, extracts file metadata, and detects duplicate
// files via size grouping + SHA-256 hash comparison over stdin/stdout JSON IPC.
// Requires OpenSSL (-lcrypto).

#include <openssl/evp.h>

#include <algorithm>
#include <array>
#include <atomic>
#include <cctype>
#include <chrono>
#include <condition_variable>
#include <cstdint>
#include <cstdio>
#if defined(_WIN32)
#include <io.h>
#else
#include <unistd.h>
#endif
#include <filesystem>
#include <fstream>
#include <iostream>
#include <memory>
#include <mutex>
#include <string>
#include <system_error>
#include <thread>
#include <unordered_map>
#include <vector>

#include <nlohmann/json.hpp>
#include <queue>
#include <unordered_set>

#ifdef _WIN32
#ifndef NOMINMAX
#define NOMINMAX
#endif
#ifndef WIN32_LEAN_AND_MEAN
#define WIN32_LEAN_AND_MEAN
#endif
#include <windows.h>
#else
#include <dirent.h>
#include <sys/stat.h>
#include <unistd.h>
#endif

namespace fs = std::filesystem;
using json = nlohmann::json;

namespace {

using DigestContext = std::unique_ptr<EVP_MD_CTX, decltype(&EVP_MD_CTX_free)>;

struct FileRecord {
    std::string name;
    std::string path;
    std::string extension;
    std::uintmax_t size = 0;
    std::int64_t lastModified = 0;
    std::string hash;
    bool isDuplicate = false;
    std::string duplicateGroup;
    std::size_t duplicateCount = 1;
};

struct EngineState {
    std::mutex mtx;
    std::condition_variable cv;
    bool running = false;
    bool paused = false;
    bool stopRequested = false;
    bool finished = false;
    int progress = 0;
    std::uint64_t filesScanned = 0;
    std::uint64_t bytesScanned = 0;
    std::string jobId;
    std::vector<FileRecord> records;
    json duplicateGroups = json::array();
};

EngineState gState;
std::thread gWorker;

std::string toLowerCopy(std::string s) {
    std::transform(s.begin(), s.end(), s.begin(), [](unsigned char c) {
        return static_cast<char>(std::tolower(c));
    });
    return s;
}

std::string normalizeForCompare(const fs::path& p) {
    std::string s = p.lexically_normal().generic_string();
#ifdef _WIN32
    s = toLowerCopy(std::move(s));
#endif
    while (s.size() > 1 && s.back() == '/') {
        if (s.size() == 3 && s[1] == ':') break;
        s.pop_back();
    }
    return s;
}

bool shouldSkipPath(const fs::path& candidate, const std::vector<std::string>& normalizedSkips) {
    const std::string norm = normalizeForCompare(candidate);
    for (const auto& skip : normalizedSkips) {
        if (skip.empty()) continue;
        if (norm == skip) return true;
        if (norm.size() > skip.size() &&
            norm.compare(0, skip.size(), skip) == 0 &&
            norm[skip.size()] == '/') {
            return true;
        }
    }
    return false;
}

std::string computeSha256(const fs::path& filePath) {
    DigestContext ctx(EVP_MD_CTX_new(), EVP_MD_CTX_free);
    if (!ctx || EVP_DigestInit_ex(ctx.get(), EVP_sha256(), nullptr) != 1) {
        return "";
    }

    std::ifstream in(filePath, std::ios::binary);
    if (!in) {
        return "";
    }

    std::array<char, 64 * 1024> buf{};
    while (in) {
        in.read(buf.data(), buf.size());
        const std::streamsize n = in.gcount();
        if (n > 0 && EVP_DigestUpdate(ctx.get(), buf.data(), static_cast<std::size_t>(n)) != 1) {
            return "";
        }
    }
    if (!in.eof() && in.bad()) {
        return "";
    }

    unsigned char digest[EVP_MAX_MD_SIZE];
    unsigned int len = 0;
    if (EVP_DigestFinal_ex(ctx.get(), digest, &len) != 1) {
        return "";
    }

    static constexpr char kHex[] = "0123456789abcdef";
    std::string out;
    out.reserve(len * 2);
    for (unsigned int i = 0; i < len; ++i) {
        out.push_back(kHex[digest[i] >> 4]);
        out.push_back(kHex[digest[i] & 0x0f]);
    }
    return out;
}

std::int64_t toUnixSeconds(fs::file_time_type ft) {
    const auto sctp = std::chrono::time_point_cast<std::chrono::system_clock::duration>(
        ft - fs::file_time_type::clock::now() + std::chrono::system_clock::now());
    return std::chrono::duration_cast<std::chrono::seconds>(sctp.time_since_epoch()).count();
}

bool waitIfPausedOrStopped() {
    std::unique_lock<std::mutex> lock(gState.mtx);
    gState.cv.wait(lock, [] { return !gState.paused || gState.stopRequested; });
    return !gState.stopRequested;
}

std::vector<fs::path> resolveScanRoots(const json& payload) {
    std::vector<fs::path> roots;
    const std::string basePath = payload.value("path", "");
    const std::string mode = payload.value("scanMode", "quick_scan");

    if (mode == "quick_scan" && payload.contains("targetFolders") && payload["targetFolders"].is_array()) {
        const fs::path base = fs::u8path(basePath);
        for (const auto& folder : payload["targetFolders"]) {
            if (!folder.is_string()) continue;
            fs::path candidate = base / fs::u8path(folder.get<std::string>());
            std::error_code ec;
            if (fs::exists(candidate, ec) && fs::is_directory(candidate, ec)) {
                roots.push_back(candidate);
            }
        }
        if (roots.empty() && !basePath.empty()) {
            roots.push_back(base);
        }
        return roots;
    }

    if (!basePath.empty()) {
        roots.push_back(fs::u8path(basePath));
    }
    return roots;
}

struct DirQueue {
    std::mutex mtx;
    std::condition_variable cv;
    std::queue<fs::path> dirs;
    std::size_t activeWorkers = 0;
    bool aborted = false;

    void push(fs::path p) {
        {
            std::lock_guard<std::mutex> lock(mtx);
            dirs.push(std::move(p));
        }
        cv.notify_one();
    }

    bool pop(fs::path& out) {
        std::unique_lock<std::mutex> lock(mtx);
        cv.wait(lock, [&] { return aborted || !dirs.empty() || activeWorkers == 0; });
        if (aborted || (dirs.empty() && activeWorkers == 0)) {
            return false;
        }
        out = std::move(dirs.front());
        dirs.pop();
        ++activeWorkers;
        return true;
    }

    void done() {
        {
            std::lock_guard<std::mutex> lock(mtx);
            if (activeWorkers > 0) --activeWorkers;
        }
        cv.notify_all();
    }

    void abort() {
        {
            std::lock_guard<std::mutex> lock(mtx);
            aborted = true;
        }
        cv.notify_all();
    }
};

struct InodeKey {
    std::uint64_t dev = 0;
    std::uint64_t ino = 0;
    bool operator==(const InodeKey& o) const noexcept { return dev == o.dev && ino == o.ino; }
};

struct InodeKeyHash {
    std::size_t operator()(const InodeKey& k) const noexcept {
        return std::hash<std::uint64_t>{}(k.dev) ^ (std::hash<std::uint64_t>{}(k.ino) * 0x9e3779b97f4a7c15ULL);
    }
};

bool tryGetFileId(const fs::path& p, InodeKey& outKey) {
#ifdef _WIN32
    HANDLE h = ::CreateFileW(p.wstring().c_str(), 0,
                             FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE,
                             nullptr, OPEN_EXISTING, FILE_FLAG_BACKUP_SEMANTICS, nullptr);
    if (h == INVALID_HANDLE_VALUE) return false;
    BY_HANDLE_FILE_INFORMATION info{};
    const BOOL ok = ::GetFileInformationByHandle(h, &info);
    ::CloseHandle(h);
    if (!ok) return false;
    outKey.dev = info.dwVolumeSerialNumber;
    outKey.ino = (static_cast<std::uint64_t>(info.nFileIndexHigh) << 32) | info.nFileIndexLow;
    return true;
#else
    struct stat st{};
    if (::lstat(p.c_str(), &st) != 0) return false;
    outKey.dev = static_cast<std::uint64_t>(st.st_dev);
    outKey.ino = static_cast<std::uint64_t>(st.st_ino);
    return true;
#endif
}

void runScanJob(json payload) {
    const std::vector<fs::path> roots = resolveScanRoots(payload);
    const bool includeHidden = payload.value("includeHidden", true);
    const bool hashDuplicates = payload.value("hashDuplicates", true);
    const bool ignorePackages = payload.value("ignorePackages", true);

    static const std::unordered_set<std::string> kPackageDirs = {
        "node_modules", ".venv", "venv", "__pycache__", "site-packages",
        "dist", "build", ".git", ".cargo", ".npm", ".pnpm-store",
        ".gradle", "target", "vendor", "packages", "pods", "bower_components"
    };

    auto isHiddenName = [](const fs::path& p) -> bool {
        const std::string name = p.filename().u8string();
        if (!name.empty() && name[0] == '.') return true;
#ifdef _WIN32
        const DWORD attrs = ::GetFileAttributesW(p.wstring().c_str());
        if (attrs != INVALID_FILE_ATTRIBUTES && (attrs & FILE_ATTRIBUTE_HIDDEN)) return true;
#endif
        return false;
    };

    auto isPackageDir = [&](const fs::path& p) -> bool {
        if (!ignorePackages) return false;
        const std::string name = toLowerCopy(p.filename().u8string());
        return kPackageDirs.count(name) > 0;
    };

    std::vector<std::string> normalizedSkips;
    if (payload.contains("skipPaths") && payload["skipPaths"].is_array()) {
        for (const auto& item : payload["skipPaths"]) {
            if (item.is_string()) {
                normalizedSkips.push_back(normalizeForCompare(fs::u8path(item.get<std::string>())));
            }
        }
    }

    std::mutex collectMtx;
    std::unordered_set<InodeKey, InodeKeyHash> seenInodes;
    std::unordered_set<std::string> seenPaths;
    std::vector<FileRecord> collected;
    std::unordered_map<std::uintmax_t, std::vector<std::size_t>> sizeBuckets;
    std::uint64_t totalBytes = 0;

    auto recordRegularFile = [&](const fs::path& filePath, std::uintmax_t size, std::int64_t mtime) {
        InodeKey key{};
        const bool hasId = tryGetFileId(filePath, key);
        std::lock_guard<std::mutex> lock(collectMtx);
        if (hasId && !seenInodes.insert(key).second) {
            return;  // Hard link to an already-counted file: skip double counting
        }
        FileRecord rec;
        rec.name = filePath.filename().u8string();
        rec.path = filePath.u8string();
        // A path can be replaced during traversal while its file ID changes.
        if (!seenPaths.insert(rec.path).second) return;
        rec.extension = toLowerCopy(filePath.extension().u8string());
        rec.size = size;
        rec.lastModified = std::max<std::int64_t>(0, mtime);

        const std::size_t idx = collected.size();
        sizeBuckets[rec.size].push_back(idx);
        totalBytes += rec.size;
        collected.push_back(std::move(rec));

        std::lock_guard<std::mutex> stateLock(gState.mtx);
        gState.filesScanned = collected.size();
        gState.bytesScanned = totalBytes;
        const int walkPct = static_cast<int>(
            std::min<std::uint64_t>(49, (collected.size() * 49) / (collected.size() + 2000)));
        if (walkPct > gState.progress) {
            gState.progress = walkPct;
        }
    };

    // Pass 1: Multithreaded directory walker (POSIX opendir/readdir/lstat on Linux)
    DirQueue queue;
    for (const auto& root : roots) {
        std::error_code ec;
        if (!fs::exists(root, ec) || shouldSkipPath(root, normalizedSkips)) continue;
        if (fs::is_symlink(root, ec)) continue;
        if (fs::is_regular_file(root, ec)) {
            const auto sz = fs::file_size(root, ec);
            const auto ft = fs::last_write_time(root, ec);
            recordRegularFile(root, ec ? 0 : sz, ec ? 0 : toUnixSeconds(ft));
        } else if (fs::is_directory(root, ec)) {
            queue.push(root);
        }
    }

    const unsigned int hwThreads = std::thread::hardware_concurrency();
    const unsigned int numWorkers = std::clamp(hwThreads == 0 ? 4u : hwThreads, 2u, 8u);
    std::vector<std::thread> workers;
    workers.reserve(numWorkers);

    for (unsigned int w = 0; w < numWorkers; ++w) {
        workers.emplace_back([&]() {
            fs::path dirPath;
            while (queue.pop(dirPath)) {
                if (!waitIfPausedOrStopped()) {
                    queue.abort();
                    queue.done();
                    break;
                }
#ifdef _WIN32
                std::error_code ec;
                for (fs::directory_iterator it(dirPath, fs::directory_options::skip_permission_denied, ec), end;
                     it != end && !ec; it.increment(ec)) {
                    if (!waitIfPausedOrStopped()) {
                        queue.abort();
                        break;
                    }
                    const fs::path p = it->path();
                    if (shouldSkipPath(p, normalizedSkips)) continue;
                    if (!includeHidden && isHiddenName(p)) continue;
                    std::error_code tec;
                    const DWORD attrs = GetFileAttributesW(p.c_str());
                    if (attrs == INVALID_FILE_ATTRIBUTES || (attrs & FILE_ATTRIBUTE_REPARSE_POINT) || it->is_symlink(tec)) continue;
                    if (it->is_directory(tec)) {
                        if (isPackageDir(p)) continue;
                        queue.push(p);
                    } else if (it->is_regular_file(tec)) {
                        const auto sz = it->file_size(tec);
                        const auto ft = it->last_write_time(tec);
                        recordRegularFile(p, tec ? 0 : sz, tec ? 0 : toUnixSeconds(ft));
                    }
                }
#else
                DIR* dir = ::opendir(dirPath.c_str());
                if (dir != nullptr) {
                    struct dirent* ent = nullptr;
                    while ((ent = ::readdir(dir)) != nullptr) {
                        if (!waitIfPausedOrStopped()) {
                            queue.abort();
                            break;
                        }
                        const std::string name(ent->d_name);
                        if (name == "." || name == "..") continue;
                        const fs::path p = dirPath / name;
                        if (shouldSkipPath(p, normalizedSkips)) continue;
                        struct stat st{};
                        if (::lstat(p.c_str(), &st) != 0) continue;
                        if (S_ISLNK(st.st_mode)) continue;  // Skip symlinks (no loops)
                        if (S_ISDIR(st.st_mode)) {
                            queue.push(p);
                        } else if (S_ISREG(st.st_mode)) {
                            recordRegularFile(p, static_cast<std::uintmax_t>(st.st_size),
                                              static_cast<std::int64_t>(st.st_mtime));
                        }
                    }
                    ::closedir(dir);
                }
#endif
                queue.done();
            }
        });
    }
    for (auto& t : workers) {
        t.join();
    }

    // Publish immutable records in size order as hashes become available.
    // The backend determines group membership after ingestion.
    if (payload.value("streamResults", false)) {
        std::vector<FileRecord> ready;
        auto flush = [&] {
            std::lock_guard<std::mutex> lock(gState.mtx);
            for (auto& file : ready) gState.records.push_back(std::move(file));
            ready.clear();
            gState.progress = 50 + int(49 * gState.records.size() / std::max<size_t>(1, collected.size()));
        };
        for (auto& bucket : sizeBuckets) {
            for (auto idx : bucket.second) {
                auto& file = collected[idx];
                if (hashDuplicates && bucket.second.size() > 1 && waitIfPausedOrStopped())
                    file.hash = computeSha256(fs::u8path(file.path));
            }
            // Keep matching hashes adjacent so a batch usually contains the whole group.
            if (hashDuplicates && bucket.second.size() > 1) {
                std::sort(bucket.second.begin(), bucket.second.end(), [&](size_t a, size_t b) {
                    return collected[a].hash < collected[b].hash;
                });
            }
            for (auto idx : bucket.second) {
                ready.push_back(std::move(collected[idx]));
                if (ready.size() >= 500) flush();
            }
        }
        flush();
        std::lock_guard<std::mutex> lock(gState.mtx);
        if (!gState.stopRequested) gState.progress = 100;
        gState.running = false;
        gState.finished = true;
        return;
    }

    // Pass 2: Hash comparison only for files sharing the same byte size
    std::unordered_map<std::string, std::vector<std::size_t>> hashGroups;
    if (hashDuplicates) {
        std::vector<std::size_t> candidateIndices;
        for (const auto& kv : sizeBuckets) {
            if (kv.second.size() > 1) {
                candidateIndices.insert(candidateIndices.end(), kv.second.begin(), kv.second.end());
            }
        }

        const std::size_t totalCandidates = candidateIndices.size();
        for (std::size_t i = 0; i < totalCandidates; ++i) {
            if (!waitIfPausedOrStopped()) break;

            const std::size_t idx = candidateIndices[i];
            const std::string digest = computeSha256(fs::u8path(collected[idx].path));
            if (!digest.empty()) {
                collected[idx].hash = digest;
                const std::string groupKey = std::to_string(collected[idx].size) + ":" + digest;
                hashGroups[groupKey].push_back(idx);
            }

            std::lock_guard<std::mutex> lock(gState.mtx);
            if (totalCandidates > 0) {
                const int hashPct = static_cast<int>(((i + 1) * 49) / totalCandidates);
                const int nextPct = std::clamp(50 + hashPct, 50, 99);
                if (nextPct > gState.progress) {
                    gState.progress = nextPct;
                }
            }
        }
    }

    json dupSummary = json::array();
    for (const auto& kv : hashGroups) {
        if (kv.second.size() > 1) {
            const std::string& sha = collected[kv.second.front()].hash;
            json paths = json::array();
            for (const std::size_t idx : kv.second) {
                collected[idx].isDuplicate = true;
                collected[idx].duplicateGroup = sha;
                collected[idx].duplicateCount = kv.second.size();
                paths.push_back(collected[idx].path);
            }
            dupSummary.push_back({
                {"hash", sha},
                {"size", collected[kv.second.front()].size},
                {"count", kv.second.size()},
                {"paths", paths}
            });
        }
    }

    std::lock_guard<std::mutex> lock(gState.mtx);
    gState.records = std::move(collected);
    gState.duplicateGroups = std::move(dupSummary);
    gState.filesScanned = gState.records.size();
    gState.bytesScanned = totalBytes;
    gState.progress = gState.stopRequested ? gState.progress : 100;
    gState.running = false;
    gState.finished = true;
}

json buildResultsJson(std::size_t offset = 0, std::size_t limit = 0) {
    std::lock_guard<std::mutex> lock(gState.mtx);
    const std::size_t totalRecords = gState.records.size();
    const std::size_t start = std::min(offset, totalRecords);
    const std::size_t end = (limit > 0) ? std::min(totalRecords, start + limit) : totalRecords;
    json recordsArr = json::array();
    for (std::size_t i = start; i < end; ++i) {
        const auto& rec = gState.records[i];
        json item = {
            {"name", rec.name},
            {"path", rec.path},
            {"extension", rec.extension},
            {"size", rec.size},
            {"lastModified", rec.lastModified}
        };
        if (!rec.hash.empty()) {
            item["hash"] = rec.hash;
        }
        if (rec.isDuplicate) {
            item["isDuplicate"] = true;
            item["duplicateGroup"] = rec.duplicateGroup;
            item["duplicateCount"] = rec.duplicateCount;
        }
        recordsArr.push_back(std::move(item));
    }
    return json({
        {"status", "ok"},
        {"command", "RESULTS"},
        {"jobId", gState.jobId},
        {"filesScanned", gState.filesScanned},
        {"bytesScanned", gState.bytesScanned},
        {"totalRecords", totalRecords},
        {"offset", start},
        {"hasMore", end < totalRecords},
        {"records", recordsArr},
        {"duplicates", (limit == 0 && start == 0) ? gState.duplicateGroups : json::array()}
    });
}

}  // namespace

namespace disklens::scanner {

int runScannerEngineWorker() {
    // Double-clicking the scanner directly shows a blank window because it is a
    // pipe-driven helper spawned by the agent. Detect an interactive console
    // and explain instead of waiting forever on stdin.
#if defined(_WIN32)
    if (_isatty(_fileno(stdin))) {
        std::cout << "disklens-scanner is a helper process started automatically "
                     "by disklens-agent.exe.\nRun disklens-agent.exe instead.\n";
        return 0;
    }
#else
    if (isatty(STDIN_FILENO)) {
        std::cout << "disklens-scanner is a helper process started automatically "
                     "by disklens-agent. Run disklens-agent instead.\n";
        return 0;
    }
#endif

    std::string line;
    while (std::getline(std::cin, line)) {
        if (!line.empty() && line.back() == '\r') {
            line.pop_back();
        }
        if (line.empty()) {
            continue;
        }

        json req;
        try {
            req = json::parse(line);
        } catch (...) {
            std::cout << json({{"status", "error"}, {"message", "Malformed JSON"}}).dump() << std::endl;
            continue;
        }

        const std::string cmd = req.value("command", "");
        const json payload = req.contains("payload") ? req["payload"] : json::object();

        if (cmd == "PING") {
            std::cout << json({{"status", "ok"}, {"command", "PING"}, {"alive", true}}).dump() << std::endl;
            continue;
        }

        if (cmd == "START") {
            if (gWorker.joinable()) {
                {
                    std::lock_guard<std::mutex> lock(gState.mtx);
                    gState.stopRequested = true;
                }
                gState.cv.notify_all();
                gWorker.join();
            }

            {
                std::lock_guard<std::mutex> lock(gState.mtx);
                gState.running = true;
                gState.paused = false;
                gState.stopRequested = false;
                gState.finished = false;
                gState.progress = 0;
                gState.filesScanned = 0;
                gState.bytesScanned = 0;
                gState.jobId = payload.is_object() ? payload.value("jobId", "") : "";
                gState.records.clear();
                gState.duplicateGroups = json::array();
            }

            gWorker = std::thread(runScanJob, payload);
            std::cout << json({{"status", "ok"}, {"command", "START"}, {"running", true}}).dump() << std::endl;
            continue;
        }

        if (cmd == "PAUSE") {
            {
                std::lock_guard<std::mutex> lock(gState.mtx);
                gState.paused = true;
            }
            std::cout << json({{"status", "ok"}, {"command", "PAUSE"}, {"paused", true}}).dump() << std::endl;
            continue;
        }

        if (cmd == "RESUME") {
            {
                std::lock_guard<std::mutex> lock(gState.mtx);
                gState.paused = false;
            }
            gState.cv.notify_all();
            std::cout << json({{"status", "ok"}, {"command", "RESUME"}, {"running", true}}).dump() << std::endl;
            continue;
        }

        if (cmd == "PROGRESS") {
            std::lock_guard<std::mutex> lock(gState.mtx);
            std::cout << json({
                {"status", "ok"},
                {"command", "PROGRESS"},
                {"jobId", gState.jobId},
                {"progress", gState.progress},
                {"totalRecords", gState.records.size()},
                {"filesScanned", gState.filesScanned},
                {"bytesScanned", gState.bytesScanned},
                {"finished", gState.finished}
            }).dump() << std::endl;
            continue;
        }

        if (cmd == "RESULTS") {
            if (gWorker.joinable()) {
                bool isFinished = false;
                {
                    std::lock_guard<std::mutex> lock(gState.mtx);
                    isFinished = gState.finished;
                }
                if (isFinished) {
                    gWorker.join();
                }
            }
            std::size_t offset = 0;
            std::size_t limit = 0;
            if (payload.is_object()) {
                if (payload.contains("offset") && payload["offset"].is_number_unsigned()) {
                    offset = payload["offset"].get<std::size_t>();
                }
                if (payload.contains("limit") && payload["limit"].is_number_unsigned()) {
                    limit = payload["limit"].get<std::size_t>();
                }
            }
            std::cout << buildResultsJson(offset, limit).dump() << std::endl;
            continue;
        }

        if (cmd == "STOP_COLLECT") {
            {
                std::lock_guard<std::mutex> lock(gState.mtx);
                gState.stopRequested = true;
            }
            gState.cv.notify_all();
            if (gWorker.joinable()) {
                gWorker.join();
            }
            std::lock_guard<std::mutex> lock(gState.mtx);
            std::cout << json({
                {"status", "ok"},
                {"command", "STOP_COLLECT"},
                {"jobId", gState.jobId},
                {"filesScanned", gState.filesScanned},
                {"bytesScanned", gState.bytesScanned},
                {"totalRecords", gState.records.size()},
                {"finished", true}
            }).dump() << std::endl;
            continue;
        }

        if (cmd == "STOP") {
            {
                std::lock_guard<std::mutex> lock(gState.mtx);
                gState.stopRequested = true;
            }
            gState.cv.notify_all();
            if (gWorker.joinable()) {
                gWorker.join();
            }
            std::cout << json({{"status", "ok"}, {"command", "STOP"}, {"stopped", true}}).dump() << std::endl;
            return 0;
        }

        std::cout << json({{"status", "error"}, {"message", "Unknown command"}}).dump() << std::endl;
    }

    {
        std::lock_guard<std::mutex> lock(gState.mtx);
        gState.stopRequested = true;
    }
    gState.cv.notify_all();
    if (gWorker.joinable()) {
        gWorker.join();
    }
    return 0;
}

}  // namespace disklens::scanner

#ifdef DISKLENS_SCANNER_STANDALONE
int main() {
    return disklens::scanner::runScannerEngineWorker();
}
#endif
