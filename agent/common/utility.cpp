#include "declarations.cpp"

#include <algorithm>
#include <cctype>
#include <cstdlib>
#include <ctime>
#include <filesystem>
#include <iomanip>
#include <sstream>
#include <system_error>

namespace fs = std::filesystem;

namespace disklens::utility {

std::string trim(const std::string& text) {
    const char* spaces = " \t\r\n";
    const auto first = text.find_first_not_of(spaces);
    if (first == std::string::npos) return "";
    const auto last = text.find_last_not_of(spaces);
    return text.substr(first, last - first + 1);
}

std::string toLower(std::string text) {
    std::transform(text.begin(), text.end(), text.begin(),
                   [](unsigned char c) { return static_cast<char>(std::tolower(c)); });
    return text;
}

std::string currentTimestamp() {
    const std::time_t now = std::time(nullptr);
    std::tm local{};
#ifdef _WIN32
    localtime_s(&local, &now);
#else
    localtime_r(&now, &local);
#endif
    std::ostringstream out;
    out << std::put_time(&local, "%Y-%m-%d %H:%M:%S");
    return out.str();
}

bool fileExists(const std::string& path) {
    std::error_code error;
    return fs::is_regular_file(path, error);
}

bool ensureDirectory(const std::string& path) {
    std::error_code error;
    fs::create_directories(path, error);
    return fs::is_directory(path, error);
}

bool isSafeId(const std::string& id) {
    if (id.empty() || id.size() > 100) return false;
    return std::all_of(id.begin(), id.end(), [](unsigned char c) {
        return std::isalnum(c) || c == '-' || c == '_';
    });
}

bool isLoopbackHost(const std::string& host) {
    return host == "localhost" || host == "127.0.0.1" ||
           host == "::1" || host == "[::1]";
}

std::string getAppHome() {
    if (const char* configured = std::getenv("DISKLENS_HOME"); configured != nullptr) {
        if (!trim(configured).empty()) return std::filesystem::absolute(configured).lexically_normal().string();
    }

#ifdef _WIN32
    if (const char* localAppData = std::getenv("LOCALAPPDATA"); localAppData != nullptr) {
        if (!trim(localAppData).empty()) {
            return (std::filesystem::path(localAppData) / "DiskLens").lexically_normal().string();
        }
    }
    if (const char* userProfile = std::getenv("USERPROFILE"); userProfile != nullptr) {
        if (!trim(userProfile).empty()) {
            return (std::filesystem::path(userProfile) / "DiskLens").lexically_normal().string();
        }
    }
#else
    if (const char* home = std::getenv("HOME"); home != nullptr) {
        if (!trim(home).empty()) {
            return (std::filesystem::path(home) / ".disklens").lexically_normal().string();
        }
    }
#endif

    return std::filesystem::absolute("DiskLens").lexically_normal().string();
}

std::string resolveAppPath(const std::string& path) {
    const std::filesystem::path value(path);
    if (value.is_absolute()) return value.lexically_normal().string();
    return (std::filesystem::path(getAppHome()) / value).lexically_normal().string();
}

std::string getOsName() {
#if defined(_WIN32)
    return "Windows";
#elif defined(__linux__)
    return "Linux";
#else
    return "Unknown";
#endif
}

}  // namespace disklens::utility
