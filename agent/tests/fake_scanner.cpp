#include <chrono>
#include <iostream>
#include <string>
#include <thread>
#include <nlohmann/json.hpp>

int main(int argc, char* argv[]) {
    std::string mode = (argc > 1) ? argv[1] : "";
    if (mode == "CRASH") {
        return 42;
    }
    if (mode == "HANG") {
        std::this_thread::sleep_for(std::chrono::seconds(10));
        return 0;
    }

    nlohmann::json args = nlohmann::json::array();
    for (int i = 1; i < argc; ++i) {
        args.push_back(argv[i]);
    }
    nlohmann::json startup = {{"event", "started"}, {"argc", argc}, {"args", args}};
    std::cout << startup.dump() << std::endl;

    std::string line;
    while (std::getline(std::cin, line)) {
        if (!line.empty() && line.back() == '\r') {
            line.pop_back();
        }
        if (line == "EXIT") {
            std::cout << R"({"event":"exiting"})" << std::endl;
            return 0;
        }
        if (line == "HANG") {
            std::this_thread::sleep_for(std::chrono::seconds(10));
            return 0;
        }
        if (line == "CRASH") {
            return 7;
        }
        nlohmann::json reply = {{"event", "echo"}, {"line", line}};
        std::cout << reply.dump() << std::endl;
    }
    return 0;
}
