#include <string>

namespace disklens::security {

bool saveCredential(const std::string& key, const std::string& secret);
bool getCredential(const std::string& key, std::string& out_secret);
void clearCredentials();

}

namespace disklens::auth {

constexpr const char* kPrimaryAgentCredentialKey = "disklens_agent_credential";

bool storeCredential(const std::string& credential) {
    if (credential.empty()) {
        return false;
    }
    return disklens::security::saveCredential(kPrimaryAgentCredentialKey, credential);
}

bool retrieveCredential(std::string& out_credential) {
    return disklens::security::getCredential(kPrimaryAgentCredentialKey, out_credential);
}

void deleteCredential() {
    disklens::security::clearCredentials();
}

}
