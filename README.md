# DiskLens
### Cross-Platform Disk Usage Analyzer & Duplicate File Finder

DiskLens is a cross-platform disk usage analyzer designed to help users understand disk space consumption, identify large files and folders, and safely detect and remove duplicate files.

It provides a clear visualization of disk usage through an interactive web dashboard while performing filesystem operations through a dedicated native OS core.

---

## 1. Project Team

| Registration No. | Team Member | Role |
|---|---|---|
| F2024266767 | Huzaifa Mushtaq | Developer |
| F2024266761 | M. Hassan Zahid | Developer |
| F2024266796 | M. Arham Abdul Qayyum | Developer & QA Tester |
| F2024266754 | Moazzam Rasheed | Developer |

---

## 2. Project Overview

DiskLens aims to simplify disk space management by providing detailed information about files, directories, and duplicate data stored on a system.

The application follows a **three-layer architecture** that separates the frontend, backend, and operating system operations.

### System Architecture

```mermaid
flowchart TD
    A["React.js Frontend"] -->|"HTTPS / REST API"| B["Node.js Backend"]
    B -->|"JSON IPC Pipe"| C["C++ OS Core"]
    B <--> D[("Supabase Database")]
    C --> E["Local File System"]
    
    A --> F["Interactive Dashboard"]
    F --> G["Disk Usage Treemap"]
    F --> H["Largest Files"]
    F --> I["Duplicate File Groups"]
    F --> J["Scan History"]
```

**Architecture Principles:**

- The frontend never communicates directly with the operating system.
- All filesystem operations are handled by the C++ core.
- Node.js manages authentication, validation, API requests, and communication with the native core.
- Supabase stores application data, scan results, and audit records.
- Raw file contents remain on the target machine. Only required filesystem metadata and file hashes are processed by the application.

---

## 3. Technology Stack

| Component | Technology | Responsibilities |
|---|---|---|
| Frontend | React.js | Dashboard, interactive treemap, largest files, duplicate groups, and scan history |
| Backend | Node.js | REST APIs, authentication, input validation, IPC communication, and database operations |
| OS Core | C++ (Linux) | Filesystem traversal, multithreading, file hashing, link handling, and safe deletion |
| Database | Supabase | User records, scan jobs, directory trees, duplicate groups, and audit logs |
| Communication | REST API, HTTPS & JSON IPC | Secure frontend-backend and backend-core communication |
| Deployment | Vercel | Application deployment |
| CI/CD | Jenkins | Automated builds and validation for pull requests |

---

## 4. Core Features

### 4.1 Multithreaded Disk Scanning

DiskLens uses multithreaded directory traversal to scan directories efficiently.

Key operations include:

- POSIX directory functions: `opendir()`, `readdir()`, and `stat()/lstat()`.
- Parallel directory processing using POSIX threads (Pthreads).
- Mutex-based synchronization for shared resources.
- Accurate file and directory size calculation.
- Handling of inaccessible files and directories.

### 4.2 Hard Link & Symbolic Link Safety

The scanning engine handles filesystem links carefully to prevent incorrect results and infinite traversal loops.

- Tracks `(st_dev, st_ino)` pairs to identify filesystem objects.
- Prevents hard-linked files from being double-counted.
- Detects symbolic links and avoids circular symlink traversal.
- Uses safe filesystem traversal to prevent infinite loops.

### 4.3 Duplicate File Detection

DiskLens uses a two-stage duplicate detection pipeline to reduce unnecessary hashing operations.

**Stage 1: File Size Grouping**

Files are initially grouped by their exact byte size. Files with different sizes cannot be duplicates.

**Stage 2: SHA-256 Hash Verification**

Only files having the same size are processed for SHA-256 hashing. Files with matching hashes are grouped as duplicate candidates.

```mermaid
flowchart TD
    A["Start Duplicate Detection"] --> B["Collect Scanned Files"]
    B --> C["Group Files by Exact Size"]
    C --> D{"Same-Size Candidates?"}
    D -->|"No"| E["Skip Hashing"]
    D -->|"Yes"| F["Calculate SHA-256 Hash"]
    F --> G{"Hashes Match?"}
    G -->|"Yes"| H["Add to Duplicate Group"]
    G -->|"No"| I["Keep as Separate Files"]
    H --> J["Display Duplicate Results"]
    I --> J
    E --> J
```

### 4.4 Interactive Web Dashboard

The React.js dashboard provides an organized view of disk usage and scan results.

Dashboard components include:

- **Disk Usage Treemap:** Visual representation of storage consumption.
- **Largest Files:** Lists files consuming the most disk space.
- **Duplicate Groups:** Displays files identified as duplicates.
- **Scan History:** Maintains previous scan records.
- **Scan Comparison:** Compares two scans to identify disk usage growth (stretch goal).

### 4.5 Safe File Cleanup

DiskLens prioritizes safe file removal instead of permanent deletion.

- Allows users to review duplicate groups before cleanup.
- Supports moving selected files to the system trash.
- Uses the Linux trash location: `~/.local/share/Trash`.
- Keeps cleanup operations separate from scanning.
- Maintains audit records of relevant operations.

---

## 5. System Workflow

The overall system follows these steps:

1. **User Access:** The user opens the DiskLens web application.
2. **Authentication:** The backend verifies the user's authentication.
3. **Scan Request:** The frontend sends a scan request through the REST API.
4. **Backend Processing:** Node.js validates the request and communicates with the C++ core.
5. **Filesystem Scanning:** The C++ engine scans directories using multithreaded traversal.
6. **Metadata Processing:** File sizes, paths, and filesystem information are collected.
7. **Duplicate Detection:** Files are grouped by size and verified using SHA-256.
8. **Database Storage:** Scan results and relevant metadata are stored in Supabase.
9. **Dashboard Results:** The frontend displays disk usage, largest files, and duplicate groups.
10. **Safe Cleanup:** The user can review and move selected duplicate files to trash.

---

## 6. Security & Data Privacy

DiskLens follows a layered architecture to keep filesystem operations controlled and protect user data.

- Authenticated communication between frontend and backend.
- HTTPS encryption for web traffic.
- Backend input validation before filesystem operations.
- Controlled communication between Node.js and the C++ executable through JSON IPC.
- No direct operating system access from the browser.
- Raw file contents remain on the target machine.
- File hashes and required metadata are used for duplicate detection.
- User actions and cleanup operations can be recorded through audit logs.

---

## 7. Final Demonstration & Testing

The final demonstration will verify the correctness, reliability, and safety of the scanning engine.

A dedicated test directory will contain:

- Normal files of different sizes.
- Multiple copies of identical files.
- Files with identical sizes but different contents.
- Nested directories.
- Hard-linked files.
- Symbolic links.
- A circular symbolic link loop.

### Expected Results

| Test Case | Expected Result |
|---|---|
| Normal Directory Scan | Accurate file and directory information |
| Duplicate Files | Correct duplicate identification |
| Same Size, Different Content | Files must not be marked as duplicates |
| Hard Links | No double-counting of the same filesystem object |
| Circular Symlinks | Scan completes without infinite loops |
| Safe Cleanup | Selected files are moved to trash |
| Scan History | Previous scan records are available |
| Scan Comparison | Storage growth can be compared between scans (stretch goal) |

---

## 8. Deployment & Continuous Integration

DiskLens uses Vercel for application deployment and Jenkins for CI/CD automation.

The planned development workflow includes:

1. Developers work on their respective feature branches.
2. Changes are pushed to GitHub.
3. Developers create Pull Requests for review.
4. Jenkins automatically builds and validates pull request changes.
5. Reviewed changes are merged into the development branch.
6. Approved changes are prepared for deployment.

---

## 9. Project Objectives

The primary objectives of DiskLens are:

- Make disk space consumption easier to understand.
- Identify large files and storage-heavy directories.
- Detect duplicate files efficiently.
- Handle filesystem links safely.
- Provide an interactive and user-friendly dashboard.
- Enable safe duplicate file cleanup.
- Maintain scan history for future analysis.
- Build a modular and maintainable cross-platform application.

---

## 10. Project Status

**Project:** DiskLens  
**Category:** Operating Systems / Disk Management  
**Architecture:** Three-Layer Architecture  
**Development:** In Progress

DiskLens is being developed as an educational and practical system that combines operating system concepts, multithreading, filesystem management, backend development, database integration, and modern web technologies.

---

*DiskLens — Understand Your Storage. Manage It Smartly.*
