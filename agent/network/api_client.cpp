#include "../common/declarations.cpp"

#include <curl/curl.h>
#include <zlib.h>
#include <memory>
#include <mutex>

namespace disklens::security {
bool applyTlsSettings(CURL* curl, const std::string& caBundlePath);
}

namespace disklens::api {
using namespace std;

namespace {

constexpr size_t kMaxResponseBytes = 5 * 1024 * 1024;

mutex g_mutex;          // guards the three settings below
string g_baseUrl;
string g_caBundle;
string g_token;

bool isOk(const HttpResponse& response) {
    return response.status >= 200 && response.status < 300;
}

size_t writeBody(char* data, size_t size, size_t count, void* out) {
    auto* body = static_cast<string*>(out);
    const size_t bytes = size * count;
    if (body->size() + bytes > kMaxResponseBytes) return 0; // aborts the transfer
    body->append(data, bytes);
    return bytes;
}

bool hasLineBreak(const string& s) {
    return s.find_first_of("\r\n") != string::npos;
}

// One curl handle per request, so threads never share a handle.
HttpResponse request(const string& method, const string& endpoint,
                     const string* jsonBody, const string& tokenOverride) {
    HttpResponse response;
    string baseUrl, caBundle, storedToken;
    {
        lock_guard<mutex> lock(g_mutex);
        baseUrl = g_baseUrl;
        caBundle = g_caBundle;
        storedToken = g_token;
    }

    const string token = !tokenOverride.empty() ? tokenOverride : storedToken;

    if (baseUrl.empty()) {
        response.error = "client not initialized";
        return response;
    }
    if (endpoint.empty() || endpoint[0] != '/' || hasLineBreak(endpoint)) {
        response.error = "invalid endpoint";
        return response;
    }
    if (hasLineBreak(token)) {
        logger::logSecurityEvent("auth token rejected: contains a line break");
        response.error = "invalid auth token";
        return response;
    }

    unique_ptr<CURL, decltype(&curl_easy_cleanup)> curl(curl_easy_init(), curl_easy_cleanup);
    if (!curl) {
        response.error = "could not create an HTTP handle";
        return response;
    }
    // TLS sirf https ke liye; loopback http (local dev) par plain curl chalega.
    if (baseUrl.rfind("https://", 0) == 0) {
        if (!security::applyTlsSettings(curl.get(), caBundle)) {
            response.error = "could not create a secure HTTP handle";
            return response;
        }
    } else {
#if LIBCURL_VERSION_NUM >= 0x075500
        curl_easy_setopt(curl.get(), CURLOPT_PROTOCOLS_STR, "http");
#else
        curl_easy_setopt(curl.get(), CURLOPT_PROTOCOLS, CURLPROTO_HTTP);
#endif
    }

    string compressed;
    if (jsonBody && jsonBody->size() >= 4096 && endpoint.find("/results") != string::npos) {
        z_stream stream{};
        if (deflateInit2(&stream, 3, Z_DEFLATED, 15 + 16, 8, Z_DEFAULT_STRATEGY) == Z_OK) {
            compressed.resize(deflateBound(&stream, jsonBody->size()));
            stream.next_in = reinterpret_cast<Bytef*>(const_cast<char*>(jsonBody->data()));
            stream.avail_in = jsonBody->size();
            stream.next_out = reinterpret_cast<Bytef*>(compressed.data());
            stream.avail_out = compressed.size();
            if (deflate(&stream, Z_FINISH) == Z_STREAM_END && stream.total_out < jsonBody->size()) {
                compressed.resize(stream.total_out);
                jsonBody = &compressed;
            }
            deflateEnd(&stream);
        }
    }
    curl_slist* list = curl_slist_append(nullptr, "Accept: application/json");
    if (jsonBody) list = curl_slist_append(list, "Content-Type: application/json");
    if (jsonBody == &compressed) list = curl_slist_append(list, "Content-Encoding: gzip");
    if (!token.empty())
        list = curl_slist_append(list, ("Authorization: Bearer " + token).c_str());
    unique_ptr<curl_slist, decltype(&curl_slist_free_all)> headers(list, curl_slist_free_all);

    const string url = baseUrl + endpoint;
    curl_easy_setopt(curl.get(), CURLOPT_URL, url.c_str());
    curl_easy_setopt(curl.get(), CURLOPT_HTTPHEADER, headers.get());
    curl_easy_setopt(curl.get(), CURLOPT_WRITEFUNCTION, writeBody);
    curl_easy_setopt(curl.get(), CURLOPT_WRITEDATA, &response.body);
    curl_easy_setopt(curl.get(), CURLOPT_CONNECTTIMEOUT, 10L);
    // Final progress can include database reconciliation after the last batch.
    const bool finishing = jsonBody && endpoint.find("/progress") != string::npos &&
        (jsonBody->find("\"completed\"") != string::npos || jsonBody->find("\"cancelled\"") != string::npos);
    const long timeout = finishing ? 240L : (endpoint.find("/results") != string::npos ? 120L : 30L);
    curl_easy_setopt(curl.get(), CURLOPT_TIMEOUT, timeout);
    curl_easy_setopt(curl.get(), CURLOPT_NOSIGNAL, 1L);

    if (jsonBody) {
        curl_easy_setopt(curl.get(), CURLOPT_POSTFIELDS, jsonBody->c_str());
        curl_easy_setopt(curl.get(), CURLOPT_POSTFIELDSIZE_LARGE,
                         static_cast<curl_off_t>(jsonBody->size()));
        if (method != "POST")
            curl_easy_setopt(curl.get(), CURLOPT_CUSTOMREQUEST, method.c_str());
    }

    const CURLcode code = curl_easy_perform(curl.get());
    if (code != CURLE_OK) {
        response.error = curl_easy_strerror(code);
        response.body.clear();
        return response;
    }
    long httpStatus = 0;
    curl_easy_getinfo(curl.get(), CURLINFO_RESPONSE_CODE, &httpStatus);
    response.status = static_cast<int>(httpStatus);
    return response;
}

} // namespace

bool initializeClient(const string& baseUrl) {
    return initializeClient(baseUrl, "");
}

bool initializeClient(const string& baseUrl, const string& caBundlePath) {
    static once_flag once;
    static CURLcode initResult = CURLE_FAILED_INIT;
    call_once(once, [] { initResult = curl_global_init(CURL_GLOBAL_DEFAULT); });
    if (initResult != CURLE_OK) {
        logger::logError("curl initialization failed");
        return false;
    }

    string url = baseUrl;
    while (!url.empty() && url.back() == '/') url.pop_back();
    if (hasLineBreak(url)) {
        logger::logSecurityEvent("backend URL rejected: contains a line break");
        return false;
    }
    const bool https = url.rfind("https://", 0) == 0 && url.size() > 8;
    bool httpLoopback = false;
    if (!https && url.rfind("http://", 0) == 0) {
        const string rest = url.substr(7);
        size_t hostEnd = rest.find('/');
        const size_t colon = rest.find(':');
        if (colon != string::npos &&
            (hostEnd == string::npos || colon < hostEnd)) {
            hostEnd = colon;
        }
        httpLoopback = utility::isLoopbackHost(rest.substr(0, hostEnd));
    }
    if (!https && !httpLoopback) {
        logger::logSecurityEvent(
            "backend URL rejected: only https:// is allowed "
            "(http:// only for localhost)");
        return false;
    }

    lock_guard<mutex> lock(g_mutex);
    g_baseUrl = url;
    g_caBundle = caBundlePath;
    g_token.clear();
    return true;
}

void setAuthToken(const string& token) {
    if (hasLineBreak(token)) {
        logger::logSecurityEvent("auth token rejected: contains a line break");
        return;
    }
    lock_guard<mutex> lock(g_mutex);
    g_token = token;
}

string getBaseUrl() {
    lock_guard<mutex> lock(g_mutex);
    return g_baseUrl;
}

string getCaBundlePath() {
    lock_guard<mutex> lock(g_mutex);
    return g_caBundle;
}

HttpResponse get(const string& path, const string& token) {
    return request("GET", path, nullptr, token);
}

HttpResponse post(const string& path, const string& body, const string& token) {
    return request("POST", path, &body, token);
}

HttpResponse put(const string& path, const string& body, const string& token) {
    return request("PUT", path, &body, token);
}

bool handleError(const HttpResponse& response) {
    if (isOk(response)) return false;
    if (response.status == 0) {
        logger::logError("request failed: " + response.error);
        return true;
    }
    // The body is not logged: it may contain credentials.
    logger::logError("backend returned HTTP " + to_string(response.status));
    return response.status == 408 || response.status == 429 || response.status >= 500;
}

} // namespace disklens::api
