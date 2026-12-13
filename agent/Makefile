
CXX := g++
CXXFLAGS := -std=c++17 -O2 -Wall -Wextra -Wpedantic -pthread -Iinclude
LDFLAGS := -pthread
AR := ar
BUILD := build

ifeq ($(OS),Windows_NT)
    EXE := .exe
    LDFLAGS += -static
endif

MODULES := common/utility.cpp common/logger.cpp \
           core/config_manager.cpp core/agent_state.cpp core/agent.cpp \
           core/lifecycle_manager.cpp \
           registration/device_info.cpp registration/registration.cpp \
           network/heartbeat.cpp \
           reporting/progress_reporter.cpp reporting/error_reporter.cpp

API := network/mock_api_client.cpp

SHARED := common/declarations.cpp common/constants.cpp

DEV3_SRC := $(wildcard network/*.cpp security/*.cpp)
DEV3_OBJ := $(patsubst %.cpp,$(BUILD)/%.o,$(DEV3_SRC))

APP := $(BUILD)/disklens-agent$(EXE)
TESTS := $(addprefix $(BUILD)/,$(addsuffix $(EXE),test_common test_config test_state test_modules test_agent))

.PHONY: all test run clean dev3

all: $(APP) dev3

$(APP): main.cpp $(MODULES) $(API) $(SHARED) $(DEV3_OBJ)
	@mkdir -p $(BUILD)
	$(CXX) $(CXXFLAGS) main.cpp $(MODULES) $(API) $(SHARED) $(DEV3_OBJ) -o $@ $(LDFLAGS)

$(BUILD)/%.o: %.cpp $(wildcard include/*.hpp)
	@mkdir -p $(dir $@)
	$(CXX) $(CXXFLAGS) -c $< -o $@

dev3: $(DEV3_OBJ)
	$(AR) rcs $(BUILD)/libdev3.a $(DEV3_OBJ)

$(BUILD)/test_%$(EXE): tests/test_%.cpp $(MODULES) $(API) $(SHARED)
	@mkdir -p $(BUILD)
	$(CXX) $(CXXFLAGS) $< $(MODULES) $(API) -o $@ $(LDFLAGS)

test: $(APP) $(TESTS)
	@for t in $(TESTS); do ./$$t || exit 1; done

run: $(APP)
	./$(APP)

clean:
	rm -rf $(BUILD)
