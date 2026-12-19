# DiskLens Agent

Cross-platform C++17 agent for Windows (MSYS2 UCRT64) and Linux.

## Build

From `agent/`:

```bash
# Real HTTPS client -> build/disklens-agent (or build/disklens-agent.exe)
make

# Mock API client -> build/disklens-agent-mock (or build/disklens-agent-mock.exe)
make API=mock

# Build and run all unit & portability tests (always links mock API client)
make test
```

### Dependencies
- **Ubuntu / Linux:** `g++`, `make`, `libcurl4-openssl-dev`, `libssl-dev`, `nlohmann-json3-dev`
- **Windows (MSYS2 UCRT64):** `mingw-w64-ucrt-x86_64-gcc`, `mingw-w64-ucrt-x86_64-make`, `mingw-w64-ucrt-x86_64-curl`, `mingw-w64-ucrt-x86_64-openssl`, `mingw-w64-ucrt-x86_64-nlohmann-json`
  - When running `disklens-agent.exe` or `disklens-agent-mock.exe` from Command Prompt, ensure `C:\msys64\ucrt64\bin` is in `PATH` (or copy the required UCRT64/libcurl/OpenSSL DLLs beside the `.exe`).

## Credential Storage
- **Windows:** Persisted in `<DISKLENS_HOME>/data/credentials.bin`, encrypted with Windows DPAPI (`CryptProtectData` / `CryptUnprotectData`) bound to the current user account and written atomically.
- **Linux:** Persisted in `<DISKLENS_HOME>/data/credentials.json` with owner-only (`0600`) permissions (directory `0700`), opened with `O_NOFOLLOW`, and rejected on load if group/other permissions are set.

## Configuration (`config/agent.json`)

If `agent.json` does not exist, the agent creates a default file on startup:

```json
{
    "backendUrl": "https://localhost:3000",
    "heartbeatIntervalSeconds": 30,
    "logDirectory": "logs",
    "scannerPath": "",
    "scannerSha256": "",
    "allowedScanRoots": []
}
```

### Fields
- `backendUrl` (`string`, required): Backend API base URL. Must use `https://`.
- `heartbeatIntervalSeconds` (`integer`, required): Heartbeat polling interval in seconds (`5` to `3600`).
- `logDirectory` (`string`, required): Directory for `agent.log` and `security.log` (relative paths resolve under `DISKLENS_HOME`).
- `scannerPath` (`string`, required for scanning): Verified path to the DiskLens Scanner Engine executable. Empty by default; scanning is refused until configured.
- `scannerSha256` (`string`, required for scanning): Trusted expected SHA-256 hex digest of the scanner executable. Never computed at runtime from the target file; scanning is refused if empty or mismatched.
- `allowedScanRoots` (`array<string>`, required for scanning): Explicit allow-list of root directories that may be scanned (never defaulted to `/` or a whole drive). Scanning is refused if empty or if a target path falls outside these roots or inside protected OS system directories.
