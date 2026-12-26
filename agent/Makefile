CXX := g++
CXXFLAGS := -std=c++17 -O2 -Wall -Wextra -Wpedantic -pthread
LDFLAGS := -pthread
LDLIBS := -lcurl -lcrypto -lz
BUILD := build

ifeq ($(OS),Windows_NT)
    EXE := .exe
    SQLITE := $(BUILD)/libwinsqlite3.a
    LDLIBS += -lcrypt32 -lshell32 $(SQLITE)
else
    LDLIBS += -lsqlite3
endif

ifeq ($(API),mock)
    OBJ_DIR := $(BUILD)/obj-mock
    API_SRC := network/mock_api_client.cpp
    APP := $(BUILD)/disklens-agent-mock$(EXE)
else
    OBJ_DIR := $(BUILD)/obj-real
    API_SRC := network/api_client.cpp
    APP := $(BUILD)/disklens-agent$(EXE)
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
           reporting/upload_queue.cpp \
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
           jobs/trash_manager.cpp \
           scanner/scan_manager.cpp \
           scanner/scanner_process.cpp \
           scanner/scanner_bridge.cpp \
           scanner/scanner_engine.cpp

SHARED := common/declarations.cpp common/constants.cpp

CORE_OBJS := $(patsubst %.cpp,$(OBJ_DIR)/%.o,$(MODULES) $(API_SRC))
APP_OBJS := $(OBJ_DIR)/main.o $(CORE_OBJS)

MOCK_OBJ_DIR := $(BUILD)/obj-mock
MOCK_CORE_OBJS := $(patsubst %.cpp,$(MOCK_OBJ_DIR)/%.o,$(MODULES) network/mock_api_client.cpp)

TESTS := $(addprefix $(BUILD)/,$(addsuffix $(EXE),test_common test_config test_state test_modules test_auth test_agent test_security_gate))
FAKE_SCANNER := $(BUILD)/fake_scanner$(EXE)
SCANNER_ENGINE := $(BUILD)/disklens-scanner$(EXE)
PORTABILITY_TEST := $(BUILD)/test_portability$(EXE)

.PHONY: all test run clean

all: $(APP) $(SCANNER_ENGINE)

$(BUILD)/libwinsqlite3.a: reporting/sqlite.def
	@mkdir -p $(BUILD)
	dlltool -d $< -l $@

$(APP): $(APP_OBJS) $(SQLITE)
	@mkdir -p $(BUILD)
	$(CXX) $(APP_OBJS) -o $@ $(LDFLAGS) $(LDLIBS)

$(SCANNER_ENGINE): scanner/scanner_engine.cpp scanner/scanner_engine_main.cpp
	@mkdir -p $(BUILD)
	$(CXX) $(CXXFLAGS) $^ -o $@ $(LDFLAGS) -lcrypto

$(OBJ_DIR)/%.o: %.cpp $(SHARED)
	@mkdir -p $(dir $@)
	$(CXX) $(CXXFLAGS) -c $< -o $@

ifneq ($(OBJ_DIR),$(MOCK_OBJ_DIR))
$(MOCK_OBJ_DIR)/%.o: %.cpp $(SHARED)
	@mkdir -p $(dir $@)
	$(CXX) $(CXXFLAGS) -c $< -o $@
endif

# Unit tests depend on disklens::mock helpers, so test binaries always link MOCK_CORE_OBJS.
$(BUILD)/test_%$(EXE): tests/test_%.cpp $(MOCK_CORE_OBJS) $(SQLITE)
	@mkdir -p $(BUILD)
	$(CXX) $(CXXFLAGS) $< $(MOCK_CORE_OBJS) -o $@ $(LDFLAGS) $(LDLIBS)

$(FAKE_SCANNER): tests/fake_scanner.cpp
	@mkdir -p $(BUILD)
	$(CXX) $(CXXFLAGS) $< -o $@

test: $(TESTS) $(PORTABILITY_TEST) $(FAKE_SCANNER)
	@for t in $(TESTS); do ./$$t || exit 1; done
	@mkdir -p "$(BUILD)/test scanner dir"
	@cp "$(FAKE_SCANNER)" "$(BUILD)/test scanner dir/fake_scanner$(EXE)"
	@./$(PORTABILITY_TEST) "$(BUILD)/test scanner dir/fake_scanner$(EXE)" "$$(sha256sum "$(FAKE_SCANNER)" | cut -d' ' -f1)"

run: $(APP)
	./$(APP)

clean:
	rm -rf $(BUILD)
