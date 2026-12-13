// Requires OpenSSL (link with -lcrypto).
#include "../common/declarations.cpp"

#include <openssl/evp.h>
#include <openssl/pem.h>

#include <algorithm>
#include <array>
#include <cctype>
#include <filesystem>
#include <fstream>
#include <iterator>
#include <memory>
#include <system_error>

namespace fs = std::filesystem;

namespace disklens::security {
namespace {

using DigestContext = std::unique_ptr<EVP_MD_CTX, decltype(&EVP_MD_CTX_free)>;

// Reads in chunks, so large files are not loaded into memory.
template <typename Update>
bool readInChunks(const std::string& filePath, Update update) {
    std::ifstream file(fs::u8path(filePath), std::ios::binary);
    if (!file) return false;
    std::array<char, 64 * 1024> buffer{};
    while (file) {
        file.read(buffer.data(), buffer.size());
        const std::streamsize count = file.gcount();
        if (count > 0 && !update(buffer.data(), static_cast<size_t>(count))) return false;
    }
    return file.eof() && !file.bad();
}

std::string sha256Hex(const std::string& filePath) {
    DigestContext context(EVP_MD_CTX_new(), EVP_MD_CTX_free);
    if (!context || EVP_DigestInit_ex(context.get(), EVP_sha256(), nullptr) != 1) return "";
    const bool read = readInChunks(filePath, [&](const char* data, size_t size) {
        return EVP_DigestUpdate(context.get(), data, size) == 1;
    });
    unsigned char digest[EVP_MAX_MD_SIZE];
    unsigned int length = 0;
    if (!read || EVP_DigestFinal_ex(context.get(), digest, &length) != 1) return "";

    static const char* hex = "0123456789abcdef";
    std::string out;
    for (unsigned int i = 0; i < length; ++i) {
        out += hex[digest[i] >> 4];
        out += hex[digest[i] & 0x0f];
    }
    return out;
}

} // namespace

// expectedSha256Hex must come from a trusted source (compiled into the agent),
// not from a file the user or an attacker can edit.
bool checkFileIntegrity(const std::string& filePath, const std::string& expectedSha256Hex) {
    if (expectedSha256Hex.empty()) {
        logger::logSecurityEvent("integrity check rejected: expected SHA-256 is empty");
        return false;
    }
    std::string expected = expectedSha256Hex;
    std::transform(expected.begin(), expected.end(), expected.begin(),
                   [](unsigned char c) { return static_cast<char>(std::tolower(c)); });
    const std::string actual = sha256Hex(filePath);
    if (actual.empty()) {
        logger::logError("integrity check: cannot read file");
        return false;
    }
    if (actual != expected) {
        logger::logSecurityEvent("integrity check failed: hash mismatch");
        return false;
    }
    return true;
}

bool verifyExecutable(const std::string& exePath, const std::string& expectedSha256Hex) {
    if (exePath.empty() || expectedSha256Hex.empty()) {
        logger::logSecurityEvent("executable rejected: missing path or expected SHA-256");
        return false;
    }
    std::error_code error;
    const fs::file_status status = fs::symlink_status(fs::u8path(exePath), error);
    if (error || !fs::is_regular_file(status)) {
        logger::logSecurityEvent("executable rejected: missing, a link, or not a regular file");
        return false;
    }
#ifndef _WIN32
    const auto anyExec = fs::perms::owner_exec | fs::perms::group_exec | fs::perms::others_exec;
    if ((status.permissions() & anyExec) == fs::perms::none) {
        logger::logError("scanner file is not executable");
        return false;
    }
#endif
    return checkFileIntegrity(exePath, expectedSha256Hex);
}

// Checks a detached SHA-256 signature. publicKeyPem must be compiled into the agent.
bool verifyPackage(const std::string& packagePath, const std::string& signaturePath,
                   const std::string& publicKeyPem) {
    std::ifstream signatureFile(fs::u8path(signaturePath), std::ios::binary);
    const std::string signature((std::istreambuf_iterator<char>(signatureFile)),
                                std::istreambuf_iterator<char>());

    std::unique_ptr<BIO, decltype(&BIO_free)> bio(
        BIO_new_mem_buf(publicKeyPem.data(), static_cast<int>(publicKeyPem.size())), BIO_free);
    std::unique_ptr<EVP_PKEY, decltype(&EVP_PKEY_free)> key(
        bio ? PEM_read_bio_PUBKEY(bio.get(), nullptr, nullptr, nullptr) : nullptr, EVP_PKEY_free);
    DigestContext context(EVP_MD_CTX_new(), EVP_MD_CTX_free);

    const bool ready = !signature.empty() && key && context &&
        EVP_DigestVerifyInit(context.get(), nullptr, EVP_sha256(), nullptr, key.get()) == 1;
    const bool valid = ready &&
        readInChunks(packagePath, [&](const char* data, size_t size) {
            return EVP_DigestVerifyUpdate(context.get(), data, size) == 1;
        }) &&
        EVP_DigestVerifyFinal(context.get(),
                              reinterpret_cast<const unsigned char*>(signature.data()),
                              signature.size()) == 1;
    if (!valid) logger::logSecurityEvent("package signature verification failed");
    return valid;
}

} // namespace disklens::security
