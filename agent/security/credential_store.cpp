#include "../common/declarations.cpp"

#include <algorithm>
#include <string>
#include <unordered_map>

namespace disklens::security {

std::unordered_map<std::string, std::string>& getSecureStoreMap() {
    static std::unordered_map<std::string, std::string> store;
    return store;
}

bool saveCredential(const std::string& key, const std::string& secret) {
    if (key.empty() || secret.empty()) {
        return false;
    }
    getSecureStoreMap()[key] = secret;
    return true;
}

bool getCredential(const std::string& key, std::string& out_secret) {
    const auto& store = getSecureStoreMap();
    auto it = store.find(key);
    if (it == store.end()) {
        return false;
    }
    out_secret = it->second;
    return true;
}

void clearCredentials() {
    auto& store = getSecureStoreMap();
    for (auto& entry : store) {
        std::fill(entry.second.begin(), entry.second.end(), '\0');
    }
    store.clear();
}

}
