#pragma once
// Developer 3 - security checks
#include <string>
#include <vector>
#include <curl/curl.h>

namespace security {

// path_validator.cpp  (all paths are UTF-8; true = safe)
bool validatePath(const std::string& path);
bool preventPathTraversal(const std::string& path);
bool validateScanScope(const std::string& path, const std::vector<std::string>& allowedRoots);

// integrity_checker.cpp
bool checkFileIntegrity(const std::string& filePath, const std::string& expectedSha256Hex);
bool verifyExecutable(const std::string& exePath, const std::string& expectedSha256Hex);
bool verifyPackage(const std::string& packagePath, const std::string& signaturePath,
                   const std::string& publicKeyPem);

// tls_validator.cpp
bool applyTlsSettings(CURL* curl, const std::string& caBundlePath);
bool validateCertificate(const std::string& url, const std::string& caBundlePath = "");
bool validateConnection(const std::string& url, const std::string& caBundlePath = "");

} // namespace security
