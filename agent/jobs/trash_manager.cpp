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

// Plain-English reasons shown in the app so users understand what happened.
constexpr const char* kReasonMissingMetadata =
    "This file is missing some details from the scan. Run a new scan and try again.";
constexpr const char* kReasonUnsafePath =
    "DiskLens blocked this file for safety because its path is not allowed.";
constexpr const char* kReasonInvalidPath =
    "This file's path is not valid, so DiskLens skipped it. Run a new scan to refresh the list.";
constexpr const char* kReasonFolderMissing =
    "This file's folder no longer exists on this device. It may have been moved, renamed, or deleted since the scan. Run a new scan to refresh the list.";
constexpr const char* kReasonFolderUnreadable =
    "DiskLens could not open this file's folder. It may be protected, or you may not have permission to change it.";
constexpr const char* kReasonOutsideAllowed =
    "DiskLens is not allowed to remove files from this folder. Check the allowed folders in your Local Agent settings, or choose files from an allowed folder.";
constexpr const char* kReasonFileMissing =
    "This file no longer exists on this device. It may have been moved, renamed, or deleted since the scan. Run a new scan to refresh the list.";
constexpr const char* kReasonFileUnreadable =
    "DiskLens could not read this file. It may be protected, or you may not have permission to change it.";
constexpr const char* kReasonNotRegularFile =
    "This item is not a regular file, so DiskLens cannot move it to the Recycle Bin.";
constexpr const char* kReasonFileChanged =
    "This file changed after the scan, so DiskLens skipped it. Run a new scan and try again.";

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
        outError = "Windows could not move this file to the Recycle Bin (error code " +
                   std::to_string(rc) +
                   "). Make sure the file is not open in another app, then try again.";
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
        outError = "DiskLens could not find the Trash folder on this device. Try again or check your desktop settings.";
        return false;
    }

    fs::path filesDir = trashRoot / "files";
    fs::path infoDir = trashRoot / "info";
    std::error_code ec;
    fs::create_directories(filesDir, ec);
    fs::create_directories(infoDir, ec);
    if (ec) {
        outError = "DiskLens could not prepare the Trash folder. Try again in a moment.";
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
            outError = "DiskLens could not write Trash information for this file. Try again in a moment.";
            return false;
        }
        info << "[Trash Info]\n"
             << "Path=" << utf8Path << "\n"
             << "DeletionDate=" << dateOut.str() << "\n";
    }

    fs::rename(src, dest, ec);
    if (ec) {
        logger::logError("TrashManager: failed to move file to Trash: " + ec.message());
        fs::remove(infoFile, ec);
        outError =
            "DiskLens could not move this file to the Trash. Make sure you have permission to change this folder, then try again.";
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
            failedItems.push_back({{"path", path}, {"reason", kReasonMissingMetadata}});
            continue;
        }
        if (path.find('\0') != std::string::npos ||
            path.rfind("\\\\", 0) == 0 || path.rfind("//", 0) == 0 ||
            !security::preventPathTraversal(path)) {
            logger::logSecurityEvent("TrashManager: blocked unsafe file path");
            failedItems.push_back({{"path", path}, {"reason", kReasonUnsafePath}});
            continue;
        }

        const fs::path filePath = fs::u8path(path);
        const fs::path parentPath = filePath.parent_path();
        if (!filePath.is_absolute() || parentPath.empty()) {
            logger::logSecurityEvent("TrashManager: blocked non-absolute file path");
            failedItems.push_back({{"path", path}, {"reason", kReasonInvalidPath}});
            continue;
        }

        // Check the folder before the scope rules: a stale scan entry often
        // points to a folder that was moved or deleted, which is not a
        // security block and should be explained in plain language.
        std::error_code ec;
        const fs::file_status parentStatus = fs::status(parentPath, ec);
        if (parentStatus.type() == fs::file_type::not_found ||
            ec == std::errc::no_such_file_or_directory) {
            failedItems.push_back({{"path", path}, {"reason", kReasonFolderMissing}});
            continue;
        }
        if (ec || !fs::is_directory(parentStatus)) {
            failedItems.push_back({{"path", path}, {"reason", kReasonFolderUnreadable}});
            continue;
        }

        const std::string parentDir = parentPath.u8string();
        if (!security::validatePath(parentDir)) {
            logger::logSecurityEvent("TrashManager: blocked unreadable folder");
            failedItems.push_back({{"path", path}, {"reason", kReasonFolderUnreadable}});
            continue;
        }
        if (!security::validateScanScope(parentDir, cfg.allowedScanRoots)) {
            logger::logSecurityEvent("TrashManager: blocked path outside allowed roots");
            failedItems.push_back({{"path", path}, {"reason", kReasonOutsideAllowed}});
            continue;
        }

        const fs::file_status st = fs::symlink_status(filePath, ec);
        if (st.type() == fs::file_type::not_found ||
            ec == std::errc::no_such_file_or_directory) {
            failedItems.push_back({{"path", path}, {"reason", kReasonFileMissing}});
            continue;
        }
        if (ec) {
            failedItems.push_back({{"path", path}, {"reason", kReasonFileUnreadable}});
            continue;
        }
        if (!fs::is_regular_file(st)) {
            failedItems.push_back({{"path", path}, {"reason", kReasonNotRegularFile}});
            continue;
        }

        if (!security::checkFileIntegrity(path, sha256)) {
            logger::logSecurityEvent("TrashManager: SHA-256 mismatch before trash move");
            failedItems.push_back({{"path", path}, {"reason", kReasonFileChanged}});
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
