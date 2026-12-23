#include "../common/declarations.cpp"

#include <algorithm>
#include <cctype>
#include <chrono>
#include <cstdint>
#include <filesystem>
#include <fstream>
#include <iomanip>
#include <iostream>
#include <sstream>
#include <string>
#include <system_error>
#include <vector>

#include <nlohmann/json.hpp>

#ifdef _WIN32
#ifndef NOMINMAX
#define NOMINMAX
#endif
#include <windows.h>
#include <shellapi.h>
#else
#include <cstdlib>
#include <ctime>
#endif

namespace disklens::trash {
namespace {

using json = nlohmann::json;
namespace fs = std::filesystem;

struct TrashCandidate {
    std::string path;
    std::string name;
    std::uint64_t sizeBytes = 0;
    std::string sha256;
};

bool moveFileToRecycleBin(const std::string& utf8Path, std::string& outError) {
#ifdef _WIN32
    fs::path p = fs::u8path(utf8Path);
    std::wstring wpath = p.wstring();
    std::vector<wchar_t> fromBuf(wpath.begin(), wpath.end());
    fromBuf.push_back(L'\0');
    fromBuf.push_back(L'\0');

    SHFILEOPSTRUCTW op{};
    op.wFunc = FO_DELETE;
    op.pFrom = fromBuf.data();
    op.fFlags = FOF_ALLOWUNDO | FOF_NOCONFIRMATION | FOF_NOERRORUI | FOF_SILENT;

    const int rc = ::SHFileOperationW(&op);
    if (rc != 0 || op.fAnyOperationsAborted) {
        outError = "Windows Recycle Bin move failed (code " + std::to_string(rc) + ")";
        return false;
    }
    return true;
#else
    const char* xdg = std::getenv("XDG_DATA_HOME");
    const char* home = std::getenv("HOME");
    fs::path trashRoot;
    if (xdg && xdg[0] != '\0') {
        trashRoot = fs::path(xdg) / "Trash";
    } else if (home && home[0] != '\0') {
        trashRoot = fs::path(home) / ".local" / "share" / "Trash";
    } else {
        outError = "Trash directory could not be determined";
        return false;
    }

    fs::path filesDir = trashRoot / "files";
    fs::path infoDir = trashRoot / "info";
    std::error_code ec;
    fs::create_directories(filesDir, ec);
    fs::create_directories(infoDir, ec);
    if (ec) {
        outError = "Failed to prepare Trash directory";
        return false;
    }

    fs::path src = fs::u8path(utf8Path);
    std::string baseName = src.filename().u8string();
    fs::path dest = filesDir / fs::u8path(baseName);
    int counter = 1;
    while (fs::exists(dest, ec)) {
        dest = filesDir / fs::u8path(baseName + "." + std::to_string(counter++));
    }

    std::string trashName = dest.filename().u8string();
    fs::path infoFile = infoDir / fs::u8path(trashName + ".trashinfo");

    auto now = std::chrono::system_clock::to_time_t(std::chrono::system_clock::now());
    std::tm tmBuf{};
    localtime_r(&now, &tmBuf);
    std::ostringstream dateOut;
    dateOut << std::put_time(&tmBuf, "%Y-%m-%dT%H:%M:%S");

    {
        std::ofstream info(infoFile);
        if (!info) {
            outError = "Failed to write Trash metadata";
            return false;
        }
        info << "[Trash Info]\n"
             << "Path=" << utf8Path << "\n"
             << "DeletionDate=" << dateOut.str() << "\n";
    }

    fs::rename(src, dest, ec);
    if (ec) {
        fs::remove(infoFile, ec);
        outError = "Failed to move file to Trash: " + ec.message();
        return false;
    }
    return true;
#endif
}

bool postTrashResult(const std::string& requestId,
                     const std::string& status,
                     const std::vector<std::string>& movedPaths,
                     const json& failedItems) {
    json body = {
        {"status", status},
        {"movedPaths", movedPaths},
        {"failedItems", failedItems},
    };
    const std::string endpoint = "/api/agents/trash/" + requestId + "/result";
    const std::string payload = body.dump();

    HttpResponse resp = api::post(endpoint, payload, "");
    if (resp.status == 401 && auth::authenticateAgent()) {
        resp = api::post(endpoint, payload, "");
    }
    if (resp.status < 200 || resp.status >= 300) {
        logger::logError("TrashManager: failed to report trash result, HTTP " + std::to_string(resp.status));
        return false;
    }
    return true;
}

}  // namespace

bool pollAndHandleTrashRequest() {
    const AgentConfig cfg = agent::getConfig();
    if (cfg.allowedScanRoots.empty()) {
        return false;
    }

    HttpResponse resp = api::get("/api/agents/trash/next", "");
    if (resp.status == 401 && auth::authenticateAgent()) {
        resp = api::get("/api/agents/trash/next", "");
    }
    if (resp.status == 204 || resp.body.empty()) {
        return false;
    }
    if (resp.status < 200 || resp.status >= 300) {
        return false;
    }

    json payload;
    std::string requestId;
    try {
        payload = json::parse(resp.body);
        requestId = payload.at("requestId").get<std::string>();
    } catch (...) {
        logger::logError("TrashManager: invalid trash request payload");
        return false;
    }

    if (!utility::isSafeId(requestId) || !payload.contains("items") || !payload["items"].is_array()) {
        logger::logSecurityEvent("TrashManager: rejected malformed trash request");
        return false;
    }

    std::vector<TrashCandidate> verified;
    json failedItems = json::array();

    for (const auto& entry : payload["items"]) {
        if (!entry.is_object()) continue;
        std::string path = entry.value("path", "");
        std::string name = entry.value("name", "");
        std::uint64_t sizeBytes = entry.value("sizeBytes", static_cast<std::uint64_t>(0));
        std::string sha256 = entry.value("sha256", "");

        if (path.empty() || sha256.empty()) {
            failedItems.push_back({{"path", path}, {"reason", "Missing path or SHA-256 hash"}});
            continue;
        }
        if (path.find('\0') != std::string::npos ||
            path.rfind("\\\\", 0) == 0 || path.rfind("//", 0) == 0 ||
            !security::preventPathTraversal(path)) {
            logger::logSecurityEvent("TrashManager: blocked unsafe file path");
            failedItems.push_back({{"path", path}, {"reason", "Path is unsafe or traversal rejected"}});
            continue;
        }

        const fs::path filePath = fs::u8path(path);
        const fs::path parentPath = filePath.parent_path();
        if (!filePath.is_absolute() || parentPath.empty()) {
            logger::logSecurityEvent("TrashManager: blocked non-absolute file path");
            failedItems.push_back({{"path", path}, {"reason", "File path must be absolute"}});
            continue;
        }

        const std::string parentDir = parentPath.u8string();
        if (!security::validatePath(parentDir) ||
            !security::validateScanScope(parentDir, cfg.allowedScanRoots)) {
            logger::logSecurityEvent("TrashManager: blocked path outside allowed roots");
            failedItems.push_back({{"path", path}, {"reason", "Path is unsafe or outside allowed roots"}});
            continue;
        }

        std::error_code ec;
        const fs::file_status st = fs::symlink_status(filePath, ec);
        if (ec || !fs::is_regular_file(st)) {
            failedItems.push_back({{"path", path}, {"reason", "File missing, symlink, or not a regular file"}});
            continue;
        }

        if (!security::checkFileIntegrity(path, sha256)) {
            logger::logSecurityEvent("TrashManager: SHA-256 mismatch before trash move");
            failedItems.push_back({{"path", path}, {"reason", "File changed since last scan (SHA-256 mismatch)"}});
            continue;
        }

        if (name.empty()) {
            name = fs::u8path(path).filename().u8string();
        }
        verified.push_back({path, name, sizeBytes, sha256});
    }

    if (verified.empty()) {
        postTrashResult(requestId, "failed", {}, failedItems);
        std::cout << "[TRASH] Could not verify any files. No files were moved.\n" << std::flush;
        return true;
    }

    std::vector<std::string> movedPaths;
    for (const auto& item : verified) {
        std::string err;
        if (moveFileToRecycleBin(item.path, err)) {
            movedPaths.push_back(item.path);
            std::cout << "[TRASH] Moved to Recycle Bin: " << item.name << "\n" << std::flush;
        } else {
            failedItems.push_back({{"path", item.path}, {"reason", err}});
            std::cout << "[TRASH] Failed: " << item.name << " (" << err << ")\n" << std::flush;
        }
    }

    std::string status = "failed";
    if (!movedPaths.empty() && failedItems.empty()) {
        status = "completed";
    } else if (!movedPaths.empty()) {
        status = "partial";
    }

    postTrashResult(requestId, status, movedPaths, failedItems);
    logger::logInfo("TrashManager: moved " + std::to_string(movedPaths.size()) +
                    " duplicate file(s) to Recycle Bin / Trash");
    return true;
}

}  // namespace disklens::trash
