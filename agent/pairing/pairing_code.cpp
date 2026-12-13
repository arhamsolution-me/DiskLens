#include "../common/declarations.cpp"

#include <chrono>
#include <cctype>
#include <random>
#include <string>

namespace disklens::pairing {

struct PairingCodeData {
    std::string code;
    std::chrono::system_clock::time_point expires_at;
    bool used = false;
};

std::string generatePairingCode(int length, int ttl_seconds) {
    static const char charset[] = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    static thread_local std::mt19937 rng{std::random_device{}()};
    std::uniform_int_distribution<std::size_t> dist(0, sizeof(charset) - 2);

    std::string code;
    code.reserve(static_cast<std::size_t>(length));
    for (int i = 0; i < length; ++i) {
        code.push_back(charset[dist(rng)]);
    }
    (void)ttl_seconds;
    return code;
}

bool validatePairingCode(const std::string& code) {
    if (code.size() < 6 || code.size() > 12) {
        return false;
    }
    for (unsigned char ch : code) {
        if (!std::isalnum(ch)) {
            return false;
        }
    }
    return true;
}

bool checkExpiry(const std::chrono::system_clock::time_point& expires_at) {
    return std::chrono::system_clock::now() >= expires_at;
}

}
