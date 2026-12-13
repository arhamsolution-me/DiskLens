CXX ?= g++
CXXFLAGS = -std=c++17 -O2 -Wall -Wextra -Iinclude

SRC = $(wildcard network/*.cpp security/*.cpp)
OBJ = $(SRC:%.cpp=build/%.o)

build/libdev3.a: $(OBJ)
	$(AR) rcs $@ $^

build/%.o: %.cpp $(wildcard include/*.hpp)
	@mkdir -p $(dir $@)
	$(CXX) $(CXXFLAGS) -c $< -o $@

clean:
	rm -rf build

.PHONY: clean
