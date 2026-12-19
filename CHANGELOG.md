# Changelog

All notable changes to **Recall Desktop** are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.4.0] - 2026-12-16

### Added
- **Recall Desktop Identity & Isolated Storage (`ai.recall.desktop`):** Dedicated application data directory (`%APPDATA%\ai.recall.desktop\`) and recordings folder (`Recall Recordings`), running cleanly alongside legacy installs without modifying existing data.
- **Redesigned Desktop UI & Brand System:**
  - Supersampled Recall Cobalt `R.` app icon across sidebar, About dialog, taskbar, and OS installers.
  - Quiet, refined collapsible sidebar with `Ctrl+K` quick search, active recording quick-return button, and WCAG AA verified Light and Dark themes.
  - Rounded-full segmented pill Meeting Workspace navigation (`Overview`, `Summary`, `Transcript`, `Tasks`, `Notes`, `Context`).
  - Editorial centered two-column timestamped transcript view with click-to-evidence provenance navigation.
- **Unified Model Library (`Settings → Models`):** One-click on-device downloads and selection for **Parakeet v3 (Lightning)**, **OpenAI Whisper** (`tiny` → `large-v3`), and **Built-in Local AI** (`Qwen 3.5` / `Gemma 3` via bundled `llama-helper` sidecar), plus Ollama and opt-in cloud summary providers.
- **Meeting Workspace & Productivity Suite:** Rich BlockNote meeting notes persisted to SQLite, structured Tasks & Decisions with provenance citations, Context Memory threads, Calendar view, Daily Brief synthesis, Custom Templates, and FFmpeg-powered Import & Retranscribe.
- **CI, Release Automation & Developer Tooling:**
  - GitHub Actions CI (`ci.yml`) running `pnpm run verify` (TypeScript, 716 frontend/design/privacy tests, 82 contract checks) and Rust `cargo fmt` + 493 unit tests.
  - Automated Windows x64 NSIS (`.exe`) and MSI (`.msi`) release pipeline with `SHA256SUMS.txt` integrity manifests.

### Fixed
- Fresh installs now initialize SQLite immediately on startup with zero transient error banners.
- Empty meeting notes open cleanly into the BlockNote editor via **Start Writing** and persist reliably across restarts.
- Workspace **Tasks** tab stays consistent with **Overview** action items even before full summary metadata is generated.
- Home **Daily Brief** preview strips raw Markdown syntax cleanly, and sub-minute recordings display seconds (`12s`) rather than `0 min`.
- Dark Mode toast notifications match the active theme and display friendly model names.
- Removed build-time Google Fonts network dependency so Recall builds cleanly offline across Windows, macOS, and Linux.
- Added `.gitattributes` enforcing LF endings on SQL migrations for identical cross-platform `sqlx` SHA-384 checksums.
