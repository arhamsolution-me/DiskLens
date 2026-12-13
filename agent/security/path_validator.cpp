#include "../common/declarations.cpp"

#include <algorithm>
#include <cctype>
#include <cstdlib>
#include <filesystem>
#include <system_error>

#ifdef _WIN32
#ifndef NOMINMAX
#define NOMINMAX
#endif
#ifndef WIN32_LEAN_AND_MEAN
#define WIN32_LEAN_AND_MEAN
#endif
#include <windows.h>
#endif

namespace fs = std::filesystem;

namespace disklens::security {
namespace {

std::string normalized(const fs::path& part) {
    std::string text = part.u8string();
#ifdef _WIN32   // Windows paths ignore case and '/' vs '\\'
    std::replace(text.begin(), text.end(), '/', '\\');
    std::transform(text.begin(), text.end(), text.begin(),
                   [](unsigned char c) { return static_cast<char>(std::tolower(c)); });
#endif
    return text;
}

// Folder-by-folder comparison, so "Documents2" is NOT inside "Documents".
bool isInside(const fs::path& path, const fs::path& root) {
    auto p = path.begin();
    for (auto r = root.begin(); r != root.end(); ++r) {
        if (r->empty() || *r == ".") continue;   // trailing slash or '.'
        if (p == path.end() || normalized(*p) != normalized(*r)) return false;
        ++p;
    }
    return true;
}

std::vector<fs::path> blockedLocations() {
#ifdef _WIN32
    std::vector<fs::path> blocked;
    for (const char* name : {"SystemRoot", "ProgramFiles", "ProgramFiles(x86)", "ProgramW6432"}) {
        if (const char* value = std::getenv(name)) {
            if (*value != '\0') {
                std::error_code ec;
                fs::path p = fs::u8path(value).lexically_normal();
                fs::path canon = fs::canonical(p, ec);
                blocked.push_back(ec ? p : canon);
            }
        }
    }
    return blocked;
#else
    return {"/proc", "/sys", "/dev"};
#endif
}

// MinGW's std::filesystem does not resolve Windows links/junctions, so reject them.
bool hasWindowsLink(const fs::path& path) {
#ifdef _WIN32
    fs::path current;
    for (const auto& part : path.lexically_normal()) {
        current /= part;
        if (current.relative_path().empty()) continue;   // drive root
        WIN32_FIND_DATAW data;
        HANDLE handle = FindFirstFileW(current.wstring().c_str(), &data);
        if (handle == INVALID_HANDLE_VALUE) return true; // cannot check: reject
        FindClose(handle);
        if ((data.dwFileAttributes & FILE_ATTRIBUTE_REPARSE_POINT) &&
            (data.dwReserved0 == IO_REPARSE_TAG_SYMLINK ||
             data.dwReserved0 == IO_REPARSE_TAG_MOUNT_POINT))
            return true;
    }
#else
    (void)path;
#endif
    return false;
}

} // namespace

bool preventPathTraversal(const std::string& path) {
    size_t start = 0;
    while (start <= path.size()) {
        size_t end = path.find_first_of("/\\", start);
        if (end == std::string::npos) end = path.size();
        if (path.compare(start, end - start, "..") == 0) {
            logger::logSecurityEvent("path traversal rejected");
            return false;
        }
        start = end + 1;
    }
    return true;
}

// A scan path must be an absolute, existing, readable folder.
bool validatePath(const std::string& path) {
    if (path.empty() || path.find('\0') != std::string::npos) return false;
    // Network shares and device paths (\\server, \\?\) are not allowed.
    if (path.rfind("\\\\", 0) == 0 || path.rfind("//", 0) == 0) return false;

    std::error_code error;
    const fs::path target = fs::u8path(path);
    if (!target.is_absolute() || !fs::is_directory(target, error)) return false;
    fs::directory_iterator probe(target, error);
    return !error;
}

bool validateScanScope(const std::string& path, const std::vector<std::string>& allowedRoots) {
    if (allowedRoots.empty()) {
        logger::logSecurityEvent("scan path rejected: allowedScanRoots is empty");
        return false;
    }
    if (!preventPathTraversal(path) || !validatePath(path)) return false;

    std::error_code error;
    const fs::path target = fs::canonical(fs::u8path(path), error);  // resolves symlinks on Linux
    if (error || hasWindowsLink(fs::u8path(path))) {
        logger::logSecurityEvent("scan path rejected: unresolved path or link");
        return false;
    }

    for (const auto& blocked : blockedLocations()) {
        if (isInside(target, blocked)) {
            logger::logSecurityEvent("scan path rejected: system location");
            return false;
        }
    }

    for (const auto& rootText : allowedRoots) {
        const fs::path root = fs::canonical(fs::u8path(rootText), error);
        if (!error && isInside(target, root)) return true;
    }
    logger::logSecurityEvent("scan path rejected: outside allowed folders");
    return false;
}

} // namespace disklens::security
