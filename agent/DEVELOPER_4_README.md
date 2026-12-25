# DiskLens Local Agent — Developer 4 Implementation

**Branch:** `feature/Hassan-cppm3`  
**Assigned Area:** Jobs, Scanner Control & Result Reporting (22 functions across 7 `.cpp` modules + unit tests)  
**Target Platform:** Linux (`C++17`, `g++`, POSIX process/IPC APIs, `nlohmann/json`)

---

## 1. Directory Structure

```text
agent/
├── DEVELOPER_4_README.md
├── jobs/
│   ├── job_manager.cpp
│   ├── job_queue.cpp
│   └── job_scheduler.cpp
├── scanner/
│   ├── scan_manager.cpp
│   ├── scanner_process.cpp
│   └── scanner_bridge.cpp
├── reporting/
│   └── result_reporter.cpp
└── tests/
    ├── test_job_manager.cpp
    ├── test_job_queue.cpp
    ├── test_job_scheduler.cpp
    ├── test_scan_manager.cpp
    ├── test_scanner_process.cpp
    ├── test_scanner_bridge.cpp
    └── test_result_reporter.cpp
```

*(Only Developer 4's assigned files were added; Developer 1, 2, and 3 files and root `README.md` were left untouched to prevent Git merge conflicts.)*

---

## 2. Implemented Modules & Functions (22 Total)

### Jobs (`agent/jobs/`)

| File | Function Signature | Responsibility |
|---|---|---|
| `job_manager.cpp` | `bool createJob(const string& jobData)` | Parses JSON job requests, enforces scan mode rules, validates via Dev 2 security modules, and enqueues valid jobs. |
| `job_manager.cpp` | `bool startJob()` | Enforces one active scan at a time, pulls from local queue or `GET /api/agents/jobs/next`, initializes scanner, starts scan, and reports start status. |
| `job_manager.cpp` | `bool pauseJob(const string& jobId)` | Validates running job state and pauses via `pauseScan()`. |
| `job_manager.cpp` | `bool resumeJob(const string& jobId)` | Validates paused job state and resumes via `startScan()` (`RESUME` bridge command). |
| `job_manager.cpp` | `bool cancelJob(const string& jobId)` | Removes queued jobs or stops active scans via `stopScan()` and reports `"cancelled"`. |
| `job_queue.cpp` | `bool addJob(const string& jobId, const string& command, const string& path, const string& scanMode)` | Thread-safe FIFO enqueue with duplicate `jobId` rejection. |
| `job_queue.cpp` | `bool removeJob(const string& jobId)` | Removes a queued job by `jobId`. |
| `job_queue.cpp` | `string getNextJob()` | Pops the next queued job and returns it as a JSON string (`""` if empty). |
| `job_scheduler.cpp` | `bool scheduleJob(const string& jobId, const string& command, const string& path, const string& scanMode, const string& scheduledAt)` | Validates `"YYYY-MM-DD HH:MM:SS"` timestamp, rejects invalid/past times and duplicates, stores in-memory schedule. |
| `job_scheduler.cpp` | `bool executeScheduledJob()` | Submits due scheduled jobs to `createJob()` and removes them only upon successful submission. |

### Scanner (`agent/scanner/`)

| File | Function Signature | Responsibility |
|---|---|---|
| `scan_manager.cpp` | `bool initializeScanner(const string& scannerExecutablePath)` | Verifies executable via Dev 3 `verifyExecutable()` and sends `INIT` through `scanner_bridge.cpp`. |
| `scan_manager.cpp` | `bool startScan(const string& jobId, const string& path, const string& scanMode)` | Launches Scanner Engine via `scanner_process.cpp` and sends `START` (or `RESUME` if paused) through `scanner_bridge.cpp`. |
| `scan_manager.cpp` | `bool pauseScan(const string& jobId)` | Sends `PAUSE` through `scanner_bridge.cpp` and updates paused state on confirmed success. |
| `scan_manager.cpp` | `bool stopScan(const string& jobId)` | Sends `STOP` through `scanner_bridge.cpp`, terminates the scanner process, and clears state. |
| `scan_manager.cpp` | `int getProgress(const string& jobId)` | Monitors child process (`monitorScanner()`), detects crashes/completion, polls progress periodically (`>= 250ms`), forwards to Dev 1 `progress_reporter` / `error_reporter`, and triggers `reportResults()` / `reportCompleted()`. |
| `scanner_process.cpp` | `bool launchScanner(const string& executablePath, const vector<string>& args)` | Verifies executable (`verifyExecutable()`, `X_OK`), sets up `pipe()` + `FD_CLOEXEC`, `fork()` + `dup2()` + `execv()` on Linux. |
| `scanner_process.cpp` | `int monitorScanner()` | Non-blocking `waitpid(..., WNOHANG)` check returning `1` (running), `0` (clean exit), or `-1` (crash/error); closes pipe fds cleanly. |
| `scanner_process.cpp` | `bool terminateScanner()` | Closes pipes, sends `SIGTERM` (with `SIGKILL` fallback), and reaps child with `waitpid()` to prevent zombies. |
| `scanner_bridge.cpp` | `bool exchangeScanData(const string& command, const string& payload, string& outResponse)` | Sole Agent-to-Scanner communication boundary; validates commands/JSON framing, writes to IPC pipe with `poll()` timeout (`2000ms`), and returns structured JSON responses. |

### Reporting (`agent/reporting/`)

| File | Function Signature | Responsibility |
|---|---|---|
| `result_reporter.cpp` | `bool reportScanStarted(const string& jobId)` | Sends JSON `{"jobId":...,"status":"started","progress":0}` to `POST /api/jobs/{id}/progress`. |
| `result_reporter.cpp` | `bool reportResults(const string& jobId, const vector<string>& fileRecords)` | Filters/forwards metadata-only fields (`name`, `path`, `size`, `hash`) to `POST /api/jobs/{id}/results`; blocks raw file contents and tokens/credentials; retries unsent reports with exponential backoff. |
| `result_reporter.cpp` | `bool reportCompleted(const string& jobId, const string& finalStatus)` | Flushes pending retries and reports terminal status (`completed`, `failed`, `cancelled`) to `POST /api/jobs/{id}/progress`. |

---

## 3. Supported Scan Modes & Security Rules

- **Quick Scan (`quick_scan`):** Resolves `HOME` (`/home` fallback) when `path` is omitted and instructs the Scanner Engine to target `Downloads`, `Documents`, `Desktop`, `Pictures`, and `Videos`.
- **Custom Scan (`custom_scan`):** Scans a user-chosen folder path after command, traversal, and scope validation.
- **Full Scan (`full_scan`):** Scans whole system (`/`) **only when `"userPermission": true`** is provided, with `skipPaths` set to `["/proc", "/sys", "/dev"]`.
- **Scheduled Scan (`scheduled_scan`):** In-memory schedule queue triggered via `executeScheduledJob()` (lost on process exit unless persistence is added later).
- **Security Controls:** Blocks path traversal (`..`), disallowed commands, `/proc`, `/sys`, `/dev`, raw file contents (`content`, `fileContent`, `rawBytes`), and credentials/tokens in result payloads.

---

## 4. External Interfaces Required from Teammates (`extern`)

Before linking the full agent binary, confirm these exact signatures in `common/declarations.cpp` with Developers 1, 2, and 3:

- **Developer 1 (`reporting/error_reporter.cpp`, `reporting/progress_reporter.cpp`):**
  - `void reportError(const string& jobId, const string& message);`
  - `void reportScannerError(const string& jobId, const string& message);`
  - `void reportProgress(const string& jobId, int progress);`
  - `void updateScanProgress(const string& jobId, int progress);`
- **Developer 2 (`security/command_validator.cpp`, `security/path_validator.cpp`):**
  - `bool validateCommand(const string& command);`
  - `bool isCommandAllowed(const string& command);`
  - `void rejectCommand(const string& command, const string& reason);`
  - `bool validatePath(const string& path);`
  - `bool preventPathTraversal(const string& path);`
  - `bool validateScanScope(const string& path);`
- **Developer 3 (`network/api_client.cpp`, `security/integrity_checker.cpp`):**
  - `string get(const string& endpoint);`
  - `bool post(const string& endpoint, const string& jsonPayload);`
  - `bool verifyExecutable(const string& executablePath);`

---

## 5. Build & Run Unit Tests on Ubuntu / Linux

Install dependencies:

```bash
sudo apt update
sudo apt install -y g++ nlohmann-json3-dev
mkdir -p build
```

Compile and run each standalone module test (each test file includes lightweight stubs for external Developer 1/2/3 functions):

```bash
g++ -std=c++17 -Wall -Wextra agent/tests/test_job_queue.cpp agent/jobs/job_queue.cpp -o build/test_job_queue && ./build/test_job_queue

g++ -std=c++17 -Wall -Wextra agent/tests/test_scanner_bridge.cpp agent/scanner/scanner_bridge.cpp -o build/test_scanner_bridge && ./build/test_scanner_bridge

g++ -std=c++17 -Wall -Wextra agent/tests/test_scanner_process.cpp agent/scanner/scanner_process.cpp -o build/test_scanner_process && ./build/test_scanner_process

g++ -std=c++17 -Wall -Wextra agent/tests/test_result_reporter.cpp agent/reporting/result_reporter.cpp -o build/test_result_reporter && ./build/test_result_reporter

g++ -std=c++17 -Wall -Wextra agent/tests/test_scan_manager.cpp agent/scanner/scan_manager.cpp agent/scanner/scanner_process.cpp agent/scanner/scanner_bridge.cpp agent/reporting/result_reporter.cpp -o build/test_scan_manager && ./build/test_scan_manager

g++ -std=c++17 -Wall -Wextra agent/tests/test_job_manager.cpp agent/jobs/job_manager.cpp agent/jobs/job_queue.cpp agent/scanner/scan_manager.cpp agent/scanner/scanner_process.cpp agent/scanner/scanner_bridge.cpp agent/reporting/result_reporter.cpp -o build/test_job_manager && ./build/test_job_manager

g++ -std=c++17 -Wall -Wextra agent/tests/test_job_scheduler.cpp agent/jobs/job_scheduler.cpp agent/jobs/job_manager.cpp agent/jobs/job_queue.cpp agent/scanner/scan_manager.cpp agent/scanner/scanner_process.cpp agent/scanner/scanner_bridge.cpp agent/reporting/result_reporter.cpp -o build/test_job_scheduler && ./build/test_job_scheduler
```

---

## 6. Backend & Database Sprint Plan — Developer 2 Implementation (M. Hassan Zahid)

In the **Backend & Database Sprint Plan** (`TypeScript`, `Node.js 22+`, `Express`, `Supabase PostgreSQL`), **Developer 2** owns the database foundation, user pairing-code flow, Agent registration, credential/token lifecycle, and heartbeat module.

### Implemented Backend Files (7 Files)

| File | Responsibility |
|---|---|
| `Backend/supabase/migrations/001_profiles_devices_pairing.sql` | Creates `profiles`, `devices`, `pairing_codes`, and `agent_credentials` tables, constraints, indexes, owner RLS policies, and the atomic `consume_pairing_code_and_register_device(...)` PostgreSQL RPC function. |
| `Backend/src/modules/agents/agent.schemas.ts` | TypeScript request/response types and runtime payload validators (`validateRegisterAgentBody`, `validateAuthenticateAgentBody`, `validateRefreshAgentTokenBody`, `validateHeartbeatBody`). |
| `Backend/src/modules/agents/agent.service.ts` | Short-lived SHA-256 hashed pairing codes (`5 min`), atomic device registration + one-time `enrollmentToken` (`10 min`), `accessToken` (`15 min`) + `refreshToken` (`7 days`) issuance, refresh token rotation with reuse revocation, and device-scoped heartbeat updates. |
| `Backend/src/modules/agents/agent-auth.middleware.ts` | Validates `Authorization: Bearer <accessToken>` against hashed, non-revoked, non-expired `agent_credentials` and attaches `req.agent = { deviceId }`. |
| `Backend/src/modules/agents/agent.controller.ts` | Maps validated HTTP requests and service errors to consistent JSON responses (`400`, `401`, `403`, `404`, `409`). |
| `Backend/src/modules/agents/agent.routes.ts` | Registers `POST /pairing-codes`, `POST /agents/register`, `POST /agents/authenticate`, `POST /agents/refresh`, and `POST /agents/heartbeat` with rate limiting and auth middlewares. |
| `Backend/tests/agents.test.ts` | Unit tests covering schema validation, full pairing/registration/authentication/refresh/heartbeat lifecycle, expired & reused pairing codes, refresh token reuse revocation, and auth middleware/controller error mapping. |

### Integration & Verification Summary

- **Supabase Connection:** Verified live connectivity to Supabase (`devices`, `scan_jobs`, `scan_results`, `job_events` tables accessible) with local secrets kept strictly in `Backend/.env` (protected by `.gitignore` and never committed).
- **Integrated on `DiskLens-dev` (`9669ce8`):**
  - `npm run lint` (`eslint .`) — **0 errors, 0 warnings**
  - `npm run build` (`tsc`) — **Passed**
  - `npm test` (`node --test tests/*.test.ts`) — **16/16 tests passed**

