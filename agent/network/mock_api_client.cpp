// AARZI: Developer 3 ka api_client.cpp aane par isay Makefile se hata dein.
// Ye asal server se baat nahi karta.
#include "../common/declarations.cpp"

#include <mutex>

namespace {

std::mutex mockMutex;
disklens::HttpResponse forced;
bool useForced = false;
std::string path_;
std::string body_;

}  // namespace

// Sirf tests ke liye
namespace disklens::mock {

void setResponse(int status, const std::string& body) {
    std::lock_guard<std::mutex> lock(mockMutex);
    forced = {status, body};
    useForced = true;
}
void reset() {
    std::lock_guard<std::mutex> lock(mockMutex);
    useForced = false;
    path_.clear();
    body_.clear();
}
std::string lastPath() {
    std::lock_guard<std::mutex> lock(mockMutex);
    return path_;
}
std::string lastBody() {
    std::lock_guard<std::mutex> lock(mockMutex);
    return body_;
}

}  // namespace disklens::mock

namespace disklens::api {

bool initializeClient(const std::string&) {
    logger::logWarning("Using MOCK api_client: nothing is sent to a real server");
    return true;
}

HttpResponse post(const std::string& path, const std::string& body,
                  const std::string&) {
    std::lock_guard<std::mutex> lock(mockMutex);
    path_ = path;
    body_ = body;
    if (useForced) return forced;
    if (path == "/api/agents/register") {
        return {201, R"({"agentId":"mock-agent-1","enrollmentToken":"mock-token"})"};
    }
    return {200, "{}"};
}

HttpResponse get(const std::string& path, const std::string& token) {
    return post(path, "", token);
}

}  // namespace disklens::api
