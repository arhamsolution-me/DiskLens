#include "../common/declarations.cpp"

#include <cstdlib>
#include <filesystem>
#include <fstream>
#include <random>

#ifndef _WIN32
#include <unistd.h>
#endif

namespace disklens::device {
namespace {

std::string getDeviceName() {
#ifdef _WIN32
    const char* name = std::getenv("COMPUTERNAME");
    if (name != nullptr && *name != '\0') return name;
#else
    char name[256] = {};
    if (gethostname(name, sizeof(name) - 1) == 0 && name[0] != '\0') return name;
#endif
    return "Unknown-Device";
}

}  // namespace

// Random UUID, jaise 3f2b8c1e-9a4d-4e7b-b1c2-0d5e6f7a8b9c
std::string generateInstallationId() {
    std::random_device random;
    std::uniform_int_distribution<int> digit(0, 15);
    const char* hex = "0123456789abcdef";

    std::string id = "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx";
    for (char& c : id) {
        if (c == 'x') c = hex[digit(random)];
        else if (c == 'y') c = hex[8 + digit(random) % 4];
    }
    return id;
}

DeviceInfo getDeviceInfo(const std::string& dataDirectory) {
    DeviceInfo info;
    info.deviceName = getDeviceName();
    info.osName = utility::getOsName();

    if (!utility::ensureDirectory(dataDirectory)) {
        logger::logError("Device: cannot create data folder");
        return info;
    }
    const std::string path =
        (std::filesystem::path(dataDirectory) / "installation_id.txt").string();

    std::string saved;
    std::ifstream in(path);
    if (in && std::getline(in, saved)) {
        saved = utility::trim(saved);
        if (saved.size() == 36 && utility::isSafeId(saved)) {
            info.installationId = saved;  // pehle wali ID dobara use
            return info;
        }
        logger::logWarning("Device: saved installation ID is damaged, creating new");
    }

    const std::string id = generateInstallationId();
    std::ofstream out(path, std::ios::trunc);
    out << id << '\n';
    out.close();
    if (!out) {
        logger::logError("Device: cannot save installation ID");
        return info;
    }
    info.installationId = id;
    return info;
}

}  // namespace disklens::device
