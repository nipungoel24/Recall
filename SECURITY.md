# Security Policy

## Reporting a Vulnerability

If you discover a security vulnerability in **Recall**, please report it privately rather than opening a public GitHub issue.

- **Preferred method:** Use GitHub's private vulnerability reporting via the **Security → Advisories → Report a vulnerability** tab on https://github.com/nipungoel24/Recall/security.
- Include the Recall version, OS/architecture, reproduction steps, and impact assessment.

We aim to acknowledge reports within 72 hours and coordinate a fix before public disclosure.

## Security Architecture & Guarantees

Recall is built as a **local-first, zero-telemetry** Tauri 2 desktop application:

- **Strict Content Security Policy (CSP):** Production builds restrict script/connect/image origins to local app assets and Tauri IPC only (`tauri.conf.json`).
- **Least-Privilege Capabilities:** Renderer code has no direct filesystem access (`@tauri-apps/plugin-fs` capabilities are removed); all file operations pass through validated Rust commands (`path_guard.rs`).
- **Zero Telemetry & No Third-Party Updater:** Recall ships no analytics SDK, no telemetry endpoints, and no external auto-update feed. Regression tests enforce this in CI on every commit.
- **Cryptographic Asset Integrity:** Release Windows FFmpeg bundling enforces pinned SHA-256 verification and fails closed if mismatched or unpinned. Official release installers include a `SHA256SUMS.txt` manifest.
- **Opt-In Cloud AI:** Meeting audio, transcripts, notes, and Context Memory remain on-device in SQLite (`%APPDATA%\ai.recall.desktop\`) unless you explicitly configure a cloud summarization provider and supply your own API key.
