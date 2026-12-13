CXX := g++
CXXFLAGS := -std=c++17 -O2 -Wall -Wextra -Wpedantic -pthread
LDFLAGS := -pthread
LDLIBS := -lcurl -lcrypto
BUILD := build

ifeq ($(OS),Windows_NT)
    EXE := .exe
endif

ifeq ($(API),mock)
    OBJ_DIR := $(BUILD)/obj-mock
    API_SRC := network/mock_api_client.cpp
else
    OBJ_DIR := $(BUILD)/obj-real
    API_SRC := network/api_client.cpp
endif

MODULES := common/utility.cpp \
           common/logger.cpp \
           core/config_manager.cpp \
           core/agent_state.cpp \
           core/agent.cpp \
           core/lifecycle_manager.cpp \
           registration/device_info.cpp \
           registration/registration.cpp \
           authentication/agent_auth.cpp \
           authentication/credential_manager.cpp \
           authentication/session_manager.cpp \
           pairing/local_approval.cpp \
           pairing/pairing_code.cpp \
           pairing/pairing_manager.cpp \
           network/communication.cpp \
           network/connection_manager.cpp \
           network/heartbeat.cpp \
           reporting/progress_reporter.cpp \
           reporting/error_reporter.cpp \
           reporting/result_reporter.cpp \
           security/command_validator.cpp \
           security/credential_store.cpp \
           security/integrity_checker.cpp \
           security/path_validator.cpp \
           security/permission_manager.cpp \
           security/tls_validator.cpp \
           jobs/job_manager.cpp \
           jobs/job_queue.cpp \
           jobs/job_scheduler.cpp \
           scanner/scan_manager.cpp \
           scanner/scanner_process.cpp \
           scanner/scanner_bridge.cpp

SHARED := common/declarations.cpp common/constants.cpp

CORE_OBJS := $(patsubst %.cpp,$(OBJ_DIR)/%.o,$(MODULES) $(API_SRC))
APP_OBJS := $(OBJ_DIR)/main.o $(CORE_OBJS)

APP := $(BUILD)/disklens-agent$(EXE)
TESTS := $(addprefix $(BUILD)/,$(addsuffix $(EXE),test_common test_config test_state test_modules test_agent))

.PHONY: all test run clean

all: $(APP)

$(APP): $(APP_OBJS)
	@mkdir -p $(BUILD)
	$(CXX) $(APP_OBJS) -o $@ $(LDFLAGS) $(LDLIBS)

$(OBJ_DIR)/%.o: %.cpp $(SHARED)
	@mkdir -p $(dir $@)
	$(CXX) $(CXXFLAGS) -c $< -o $@

$(BUILD)/test_%$(EXE): tests/test_%.cpp $(CORE_OBJS)
	@mkdir -p $(BUILD)
	$(CXX) $(CXXFLAGS) $< $(CORE_OBJS) -o $@ $(LDFLAGS) $(LDLIBS)

test: $(TESTS)
	@for t in $(TESTS); do ./$$t || exit 1; done

run: $(APP)
	./$(APP)

clean:
	rm -rf $(BUILD)
