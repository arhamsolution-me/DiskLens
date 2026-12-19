#include "../common/declarations.cpp"

#include <algorithm>
#include <cstdint>
#include <cstdio>
#include <cstring>
#include <filesystem>
#include <fstream>
#include <mutex>
#include <nlohmann/json.hpp>
#include <string>
#include <system_error>
#include <unordered_map>
#include <vector>

#ifdef _WIN32
#ifndef NOMINMAX
#define NOMINMAX
#endif
#ifndef WIN32_LEAN_AND_MEAN
#define WIN32_LEAN_AND_MEAN
#endif
#include <windows.h>
#include <wincrypt.h>
#include <dpapi.h>
#else
#include <cerrno>
#include <fcntl.h>
#include <sys/stat.h>
#include <unistd.h>
#endif

namespace disklens::security {
namespace {

namespace fs = std::filesystem;
using Json = nlohmann::json;

std::mutex storeMutex;
std::unordered_map<std::string, std::string> memoryStore;
fs::path loadedPath;
bool loaded = false;

void secureZero(std::string& value) {
    if (!value.empty()) {
        std::fill(value.begin(), value.end(), '\0');
        volatile char* ptr = value.data();
        for (std::size_t i = 0; i < value.size(); ++i) {
            ptr[i] = '\0';
        }
        value.clear();
    }
}

void secureZeroBytes(std::vector<std::uint8_t>& bytes) {
    if (!bytes.empty()) {
        volatile std::uint8_t* ptr = bytes.data();
        for (std::size_t i = 0; i < bytes.size(); ++i) {
            ptr[i] = 0;
        }
        bytes.clear();
    }
}

void clearMemoryMapLocked() {
    for (auto& entry : memoryStore) {
        secureZero(entry.second);
    }
    memoryStore.clear();
}

fs::path credentialFilePath() {
#ifdef _WIN32
    return fs::path(utility::getAppHome()) / "data" / "credentials.bin";
#else
    return fs::path(utility::getAppHome()) / "data" / "credentials.json";
#endif
}

bool serializeStoreLocked(std::string& outJson) {
    try {
        Json data = Json::object();
        for (const auto& entry : memoryStore) {
            data[entry.first] = entry.second;
        }
        outJson = data.dump();
        return true;
    } catch (const Json::exception&) {
        return false;
    }
}

bool parseStoreLocked(const std::string& jsonText) {
    const Json data = Json::parse(jsonText, nullptr, false);
    if (data.is_discarded() || !data.is_object()) {
        return false;
    }
    clearMemoryMapLocked();
    for (auto it = data.begin(); it != data.end(); ++it) {
        if (!it.value().is_string()) {
            clearMemoryMapLocked();
            return false;
        }
        memoryStore[it.key()] = it.value().get<std::string>();
    }
    return true;
}

#ifdef _WIN32

constexpr const char* kEntropyTag = "DiskLens.Agent.Credentials.v1";

bool protectBytes(const std::string& plain, std::vector<std::uint8_t>& outEncrypted) {
    outEncrypted.clear();
    DATA_BLOB input{};
    input.pbData = reinterpret_cast<BYTE*>(const_cast<char*>(plain.data()));
    input.cbData = static_cast<DWORD>(plain.size());

    DATA_BLOB entropy{};
    entropy.pbData = reinterpret_cast<BYTE*>(const_cast<char*>(kEntropyTag));
    entropy.cbData = static_cast<DWORD>(std::strlen(kEntropyTag));

    DATA_BLOB output{};
    if (!::CryptProtectData(&input, L"DiskLensCredentials", &entropy,
                            nullptr, nullptr, CRYPTPROTECT_UI_FORBIDDEN,
                            &output)) {
        return false;
    }

    outEncrypted.assign(output.pbData, output.pbData + output.cbData);
    ::SecureZeroMemory(output.pbData, output.cbData);
    ::LocalFree(output.pbData);
    return true;
}

bool unprotectBytes(const std::vector<std::uint8_t>& encrypted, std::string& outPlain) {
    secureZero(outPlain);
    if (encrypted.empty()) {
        return false;
    }

    DATA_BLOB input{};
    input.pbData = const_cast<BYTE*>(encrypted.data());
    input.cbData = static_cast<DWORD>(encrypted.size());

    DATA_BLOB entropy{};
    entropy.pbData = reinterpret_cast<BYTE*>(const_cast<char*>(kEntropyTag));
    entropy.cbData = static_cast<DWORD>(std::strlen(kEntropyTag));

    DATA_BLOB output{};
    if (!::CryptUnprotectData(&input, nullptr, &entropy, nullptr, nullptr,
                              CRYPTPROTECT_UI_FORBIDDEN, &output)) {
        return false;
    }

    outPlain.assign(reinterpret_cast<const char*>(output.pbData), output.cbData);
    ::SecureZeroMemory(output.pbData, output.cbData);
    ::LocalFree(output.pbData);
    return true;
}

bool writeStoreLocked(const fs::path& path) {
    if (!utility::ensureDirectory(path.parent_path().string())) {
        logger::logError("CredentialStore: cannot create data directory");
        return false;
    }

    std::string plain;
    if (!serializeStoreLocked(plain)) {
        secureZero(plain);
        return false;
    }

    std::vector<std::uint8_t> encrypted;
    const bool okProtect = protectBytes(plain, encrypted);
    secureZero(plain);
    if (!okProtect) {
        logger::logError("CredentialStore: DPAPI encryption failed");
        secureZeroBytes(encrypted);
        return false;
    }

    const fs::path tmpPath = path.wstring() + L".tmp";
    HANDLE hFile = ::CreateFileW(tmpPath.wstring().c_str(), GENERIC_WRITE, 0,
                                 nullptr, CREATE_ALWAYS,
                                 FILE_ATTRIBUTE_NORMAL, nullptr);
    if (hFile == INVALID_HANDLE_VALUE) {
        secureZeroBytes(encrypted);
        logger::logError("CredentialStore: cannot open temp credential file");
        return false;
    }

    DWORD written = 0;
    const bool writeOk =
        !encrypted.empty() &&
        ::WriteFile(hFile, encrypted.data(),
                    static_cast<DWORD>(encrypted.size()), &written, nullptr) &&
        written == static_cast<DWORD>(encrypted.size()) &&
        ::FlushFileBuffers(hFile);
    ::CloseHandle(hFile);
    secureZeroBytes(encrypted);

    if (!writeOk ||
        !::MoveFileExW(tmpPath.wstring().c_str(), path.wstring().c_str(),
                       MOVEFILE_REPLACE_EXISTING | MOVEFILE_WRITE_THROUGH)) {
        std::error_code ec;
        fs::remove(tmpPath, ec);
        logger::logError("CredentialStore: cannot write credential file");
        return false;
    }
    return true;
}

bool readStoreLocked(const fs::path& path) {
    std::error_code ec;
    if (!fs::exists(path, ec)) {
        clearMemoryMapLocked();
        return true;
    }
    if (!fs::is_regular_file(path, ec)) {
        logger::logSecurityEvent("CredentialStore: credential path is not a regular file");
        return false;
    }

    std::ifstream in(path, std::ios::binary | std::ios::ate);
    if (!in) {
        return false;
    }
    const std::streamsize size = in.tellg();
    if (size <= 0 || size > 1024 * 1024) {
        logger::logSecurityEvent("CredentialStore: credential file size invalid");
        return false;
    }
    in.seekg(0, std::ios::beg);
    std::vector<std::uint8_t> encrypted(static_cast<std::size_t>(size));
    if (!in.read(reinterpret_cast<char*>(encrypted.data()), size)) {
        secureZeroBytes(encrypted);
        return false;
    }

    std::string plain;
    const bool okUnprotect = unprotectBytes(encrypted, plain);
    secureZeroBytes(encrypted);
    if (!okUnprotect) {
        logger::logSecurityEvent("CredentialStore: DPAPI decryption failed");
        secureZero(plain);
        return false;
    }

    const bool parsed = parseStoreLocked(plain);
    secureZero(plain);
    if (!parsed) {
        logger::logSecurityEvent("CredentialStore: decrypted store is invalid");
        return false;
    }
    return true;
}

#else

bool writeStoreLocked(const fs::path& path) {
    if (!utility::ensureDirectory(path.parent_path().string())) {
        logger::logError("CredentialStore: cannot create data directory");
        return false;
    }
    if (::chmod(path.parent_path().c_str(), 0700) != 0) {
        logger::logError("CredentialStore: cannot restrict data directory permissions");
        return false;
    }

    std::string plain;
    if (!serializeStoreLocked(plain)) {
        secureZero(plain);
        return false;
    }

    const fs::path tmpPath = path.string() + ".tmp";
    const int fd = ::open(tmpPath.c_str(),
                          O_WRONLY | O_CREAT | O_TRUNC | O_NOFOLLOW, 0600);
    if (fd < 0) {
        secureZero(plain);
        logger::logError("CredentialStore: cannot open temp credential file");
        return false;
    }

    if (::fchmod(fd, 0600) != 0) {
        ::close(fd);
        secureZero(plain);
        std::error_code ec;
        fs::remove(tmpPath, ec);
        logger::logError("CredentialStore: cannot restrict credential file permissions");
        return false;
    }
    std::size_t offset = 0;
    bool writeOk = true;
    while (offset < plain.size()) {
        const ssize_t n = ::write(fd, plain.data() + offset, plain.size() - offset);
        if (n <= 0) {
            if (n < 0 && errno == EINTR) continue;
            writeOk = false;
            break;
        }
        offset += static_cast<std::size_t>(n);
    }
    if (writeOk && ::fsync(fd) != 0) {
        writeOk = false;
    }
    ::close(fd);
    secureZero(plain);

    if (!writeOk || ::rename(tmpPath.c_str(), path.c_str()) != 0) {
        std::error_code ec;
        fs::remove(tmpPath, ec);
        logger::logError("CredentialStore: cannot write credential file");
        return false;
    }
    return true;
}

bool readStoreLocked(const fs::path& path) {
    const int fd = ::open(path.c_str(), O_RDONLY | O_NOFOLLOW);
    if (fd < 0) {
        if (errno == ENOENT) {
            clearMemoryMapLocked();
            return true;
        }
        logger::logSecurityEvent("CredentialStore: cannot safely open credential file");
        return false;
    }

    struct stat st{};
    if (::fstat(fd, &st) != 0 || !S_ISREG(st.st_mode)) {
        ::close(fd);
        logger::logSecurityEvent("CredentialStore: credential path is not a regular file");
        return false;
    }
    if ((st.st_mode & 0077) != 0) {
        ::close(fd);
        logger::logSecurityEvent("CredentialStore: credential file permissions are too open");
        return false;
    }
    if (st.st_size <= 0 || st.st_size > 1024 * 1024) {
        ::close(fd);
        logger::logSecurityEvent("CredentialStore: credential file size invalid");
        return false;
    }

    std::string plain(static_cast<std::size_t>(st.st_size), '\0');
    std::size_t offset = 0;
    while (offset < plain.size()) {
        const ssize_t n = ::read(fd, plain.data() + offset, plain.size() - offset);
        if (n < 0) {
            if (errno == EINTR) continue;
            ::close(fd);
            secureZero(plain);
            return false;
        }
        if (n == 0) break;
        offset += static_cast<std::size_t>(n);
    }
    ::close(fd);
    plain.resize(offset);

    const bool parsed = parseStoreLocked(plain);
    secureZero(plain);
    if (!parsed) {
        logger::logSecurityEvent("CredentialStore: stored credentials are invalid");
        return false;
    }
    return true;
}

#endif

bool ensureLoadedLocked(const fs::path& path) {
    if (loaded && loadedPath == path) {
        return true;
    }
    if (!readStoreLocked(path)) {
        clearMemoryMapLocked();
        loaded = false;
        loadedPath.clear();
        return false;
    }
    loaded = true;
    loadedPath = path;
    return true;
}

}  // namespace

bool saveCredential(const std::string& key, const std::string& secret) {
    if (key.empty() || secret.empty()) {
        return false;
    }
    std::lock_guard<std::mutex> lock(storeMutex);
    const fs::path path = credentialFilePath();
    if (!loaded || loadedPath != path) {
        if (!readStoreLocked(path)) {
            clearMemoryMapLocked();
        }
        loaded = true;
        loadedPath = path;
    }
    auto prevIt = memoryStore.find(key);
    std::string previousValue;
    const bool hadPrevious = (prevIt != memoryStore.end());
    if (hadPrevious) {
        previousValue = prevIt->second;
    }

    memoryStore[key] = secret;
    if (!writeStoreLocked(path)) {
        if (hadPrevious) {
            memoryStore[key] = previousValue;
        } else {
            memoryStore.erase(key);
        }
        secureZero(previousValue);
        return false;
    }
    secureZero(previousValue);
    return true;
}

bool getCredential(const std::string& key, std::string& out_secret) {
    secureZero(out_secret);
    if (key.empty()) {
        return false;
    }
    std::lock_guard<std::mutex> lock(storeMutex);
    const fs::path path = credentialFilePath();
    if (!ensureLoadedLocked(path)) {
        return false;
    }
    auto it = memoryStore.find(key);
    if (it == memoryStore.end()) {
        return false;
    }
    out_secret = it->second;
    return true;
}

void clearCredentials() {
    std::lock_guard<std::mutex> lock(storeMutex);
    clearMemoryMapLocked();
    const fs::path path = credentialFilePath();
    std::error_code ec;
    fs::remove(path, ec);
#ifdef _WIN32
    fs::remove(fs::path(path.wstring() + L".tmp"), ec);
#else
    fs::remove(fs::path(path.string() + ".tmp"), ec);
#endif
    loaded = false;
    loadedPath.clear();
}

}  // namespace disklens::security
