# agent folder ke andar:  make  |  make test  |  make run  |  make clean
# Windows par MSYS2 UCRT64 terminal use karein
CXX      := g++
CXXFLAGS := -std=c++17 -Wall -Wextra -Wpedantic -pthread
LDFLAGS  := -pthread
BUILD    := build

ifeq ($(OS),Windows_NT)
    EXE     := .exe
    LDFLAGS += -static
endif

MODULES := common/utility.cpp common/logger.cpp core/config_manager.cpp core/agent_state.cpp core/agent.cpp \
           core/lifecycle_manager.cpp registration/device_info.cpp registration/registration.cpp network/heartbeat.cpp \
           reporting/progress_reporter.cpp reporting/error_reporter.cpp
# AARZI: Developer 3 ka api_client.cpp aane par yahan badlein
API     := network/mock_api_client.cpp
# Ye sirf include hoti hain, alag compile nahi hotin
SHARED  := common/declarations.cpp common/constants.cpp

APP   := $(BUILD)/disklens-agent$(EXE)
TESTS := $(addprefix $(BUILD)/,$(addsuffix $(EXE),test_common test_config test_state test_modules test_agent))

.PHONY: all test run clean

all: $(APP)

$(APP): main.cpp $(MODULES) $(API) $(SHARED)
	@mkdir -p $(BUILD)
	$(CXX) $(CXXFLAGS) main.cpp $(MODULES) $(API) -o $@ $(LDFLAGS)

$(BUILD)/test_%$(EXE): tests/test_%.cpp $(MODULES) $(API) $(SHARED)
	@mkdir -p $(BUILD)
	$(CXX) $(CXXFLAGS) $< $(MODULES) $(API) -o $@ $(LDFLAGS)

test: $(APP) $(TESTS)
	@for t in $(TESTS); do ./$$t || exit 1; done

run: $(APP)
	./$(APP)

clean:
	rm -rf $(BUILD)
