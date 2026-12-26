#pragma once
#include <string>
#include <vector>
#include <cstdint>
namespace disklens::uploads {
size_t queued(const std::string&);
bool append(const std::string&, const std::vector<std::string>&, size_t offset);
bool pump(const std::string&, uint64_t, uint64_t, const std::string& terminal = "");
void resume();
}
