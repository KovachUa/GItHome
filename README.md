# GItHome

GItHome is a locally-hosted, self-managed Git server and web interface similar to GitHub or Gitea, but with an emphasis on **local security and GPG-based authentication**.

## Core Features

- **GPG Passwordless Authentication:** All user accounts are tied to GPG keys. Users log in by signing a cryptographic challenge using their private key. No passwords are ever stored.
- **Git Repositories:** Full support for standard Git workflows (Push, Pull, Clone) over HTTP and SSH.
- **Gitea-like Web Interface:** A modern, dynamic single-page application built with React, featuring:
  - Repository exploration (Files, Commits).
  - Branching and Tagging.
  - Pull Requests (creation and merging).
  - Social features (Watching repositories, Forking).
- **Session Management:** Users can view and revoke active web sessions.
- **SSH Key Management:** Interface for adding, rotating, and revoking public keys for Git SSH access.
- **Strict Repository Deletion Policies:**
  - Soft deletion with a 1-hour grace period for recovery.
  - Emergency permanent deletion that instantly wipes data from disk and DB.

## Architecture
- **Backend:** Rust / Axum. Fast, concurrent, and memory-safe.
- **Database:** PostgreSQL.
- **Frontend:** React / Vite. Served statically via Nginx.
- **Dockerized:** Entire stack is managed via Docker Compose.

## How to Run

1. Clone this repository.
2. Configure `.env` based on `.env.example`.
3. Run the application:
   ```bash
   docker compose up -d backend frontend db
   ```
4. Access the web interface at `http://127.0.0.1:3000`.

## Testing & QA

- **Functional Testing (QA):** Developed and tested by AI (Antigravity). Verified the entire API flow, including passwordless GPG authentication, Git push/pull, branch management, and Pull Requests.
- **Security Penetration Testing:** Pentesting executed by AI (Antigravity). Covered scenarios including SQL Injection, Cross-Site Scripting (XSS), Insecure Direct Object Reference (IDOR), and Path Traversal. All vulnerabilities either mitigated by Rust's strict type system / SQLx prepared statements or explicitly guarded against.

---
*Built with ❤️ and security in mind.*
