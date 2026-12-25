#include "../common/declarations.cpp"

#include <curl/curl.h>
#include <memory>

namespace disklens::security {

// Used by api_client too, so TLS rules live in one place.
bool applyTlsSettings(CURL* curl, const std::string& caBundlePath) {
    if (!curl) return false;
    bool ok = curl_easy_setopt(curl, CURLOPT_SSL_VERIFYPEER, 1L) == CURLE_OK
           && curl_easy_setopt(curl, CURLOPT_SSL_VERIFYHOST, 2L) == CURLE_OK
           && curl_easy_setopt(curl, CURLOPT_SSLVERSION,
                               static_cast<long>(CURL_SSLVERSION_TLSv1_2)) == CURLE_OK
           && curl_easy_setopt(curl, CURLOPT_FOLLOWLOCATION, 0L) == CURLE_OK;
#if LIBCURL_VERSION_NUM >= 0x075500
    ok = ok && curl_easy_setopt(curl, CURLOPT_PROTOCOLS_STR, "https") == CURLE_OK;
#else
    ok = ok && curl_easy_setopt(curl, CURLOPT_PROTOCOLS, CURLPROTO_HTTPS) == CURLE_OK;
#endif
    if (!caBundlePath.empty()) {
        ok = ok && curl_easy_setopt(curl, CURLOPT_CAINFO, caBundlePath.c_str()) == CURLE_OK;
    }
#if defined(_WIN32) && LIBCURL_VERSION_NUM >= 0x074700
    else {
        // Use the Windows certificate store. Older TLS backends may ignore this.
        curl_easy_setopt(curl, CURLOPT_SSL_OPTIONS, static_cast<long>(CURLSSLOPT_NATIVE_CA));
    }
#endif
    return ok;
}

// TLS handshake + HEAD request. Any HTTP status means the certificate was accepted.
bool validateCertificate(const std::string& url, const std::string& caBundlePath) {
    std::unique_ptr<CURL, decltype(&curl_easy_cleanup)> curl(curl_easy_init(), curl_easy_cleanup);
    if (!curl || !applyTlsSettings(curl.get(), caBundlePath)) return false;

    curl_easy_setopt(curl.get(), CURLOPT_URL, url.c_str());
    curl_easy_setopt(curl.get(), CURLOPT_NOBODY, 1L);
    curl_easy_setopt(curl.get(), CURLOPT_CONNECTTIMEOUT, 10L);
    curl_easy_setopt(curl.get(), CURLOPT_TIMEOUT, 15L);
    curl_easy_setopt(curl.get(), CURLOPT_NOSIGNAL, 1L);

    const CURLcode code = curl_easy_perform(curl.get());
    if (code == CURLE_OK) return true;

    const std::string reason = curl_easy_strerror(code);
    if (code == CURLE_PEER_FAILED_VERIFICATION || code == CURLE_SSL_CACERT_BADFILE ||
        code == CURLE_SSL_CONNECT_ERROR)
        logger::logSecurityEvent("TLS check failed: " + reason);
    else
        logger::logWarning("backend not reachable: " + reason);
    return false;
}

bool validateConnection(const std::string& url, const std::string& caBundlePath) {
    if (url.rfind("https://", 0) != 0) {
        // Sirf localhost par plain http ki ijazat (local development).
        const std::string httpPrefix = "http://";
        if (url.rfind(httpPrefix, 0) != 0) {
            logger::logSecurityEvent("insecure connection rejected: URL is not https");
            return false;
        }
        const std::string rest = url.substr(httpPrefix.size());
        size_t hostEnd = rest.find('/');
        const size_t colon = rest.find(':');
        if (colon != std::string::npos &&
            (hostEnd == std::string::npos || colon < hostEnd)) {
            hostEnd = colon;
        }
        if (!utility::isLoopbackHost(rest.substr(0, hostEnd))) {
            logger::logSecurityEvent(
                "insecure connection rejected: http is only allowed for localhost");
            return false;
        }
        return true;
    }
    return validateCertificate(url, caBundlePath);
}

} // namespace disklens::security
