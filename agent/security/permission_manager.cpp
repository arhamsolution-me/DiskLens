#include "../common/declarations.cpp"

#include <string>
#include <unordered_set>

namespace disklens::security {

std::unordered_set<std::string>& getGrantedPermissions() {
    static std::unordered_set<std::string> permissions;
    return permissions;
}

bool checkPermission(const std::string& permission_name) {
    if (permission_name.empty()) {
        return false;
    }
    const auto& permissions = getGrantedPermissions();
    return permissions.find(permission_name) != permissions.end();
}

bool grantPermission(const std::string& permission_name) {
    if (permission_name.empty()) {
        return false;
    }
    getGrantedPermissions().insert(permission_name);
    return true;
}

void revokePermission(const std::string& permission_name) {
    getGrantedPermissions().erase(permission_name);
}

}
