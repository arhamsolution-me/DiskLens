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
        if (!line.empty() && line.front() == '{') {
            try {
                auto req = nlohmann::json::parse(line);
                if (req.is_object() && req.contains("command")) {
                    const std::string cmd = req.value("command", "");
                    if (cmd == "START") {
                        std::cout << R"({"status":"ok","command":"START","running":true})" << std::endl;
                        continue;
                    }
                    if (cmd == "PROGRESS") {
                        std::cout << R"({"status":"ok","command":"PROGRESS","progress":55,"filesScanned":120,"bytesScanned":40960})" << std::endl;
                        continue;
                    }
                    if (cmd == "RESULTS") {
                        std::cout << R"({"status":"ok","command":"RESULTS","records":[{"path":"C:/test/a.txt","size":1024},{"path":"C:/test/b.txt","size":2048}]})" << std::endl;
                        continue;
                    }
                    if (cmd == "STOP") {
                        std::cout << R"({"status":"ok","command":"STOP","stopped":true})" << std::endl;
                        return 0;
                    }
                    std::cout << nlohmann::json({{"status", "ok"}, {"command", cmd}}).dump() << std::endl;
                    continue;
                }
            } catch (...) {
            }
        }
        nlohmann::json reply = {{"event", "echo"}, {"line", line}};
        std::cout << reply.dump() << std::endl;
    }
    return 0;
}
