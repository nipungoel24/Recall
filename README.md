<div align="center">
  <img src="frontend/public/icon_128x128.png" alt="Recall Desktop Icon" width="84" height="84" />
  <h1>Recall</h1>
  <p><strong>A private, local-first meeting operating system that turns conversations into searchable memory, decisions, context, and actionable work.</strong></p>

  <p>
    <a href="https://github.com/nipungoel24/Recall/actions/workflows/ci.yml">
      <img src="https://github.com/nipungoel24/Recall/actions/workflows/ci.yml/badge.svg?branch=main" alt="CI Status" />
    </a>
    <a href="https://github.com/nipungoel24/Recall/releases/latest">
      <img src="https://img.shields.io/github/v/release/nipungoel24/Recall?label=Release&color=2563EB" alt="Latest Release" />
    </a>
    <a href="LICENSE.md">
      <img src="https://img.shields.io/badge/License-MIT-green.svg" alt="MIT License" />
    </a>
    <img src="https://img.shields.io/badge/Telemetry-Zero-0f766e" alt="Zero Telemetry" />
    <img src="https://img.shields.io/badge/Platforms-Windows%20%7C%20macOS%20%7C%20Linux-475569" alt="Platforms" />
  </p>

  <p>
    <a href="https://github.com/nipungoel24/Recall/releases/latest"><strong>Download Recall Desktop</strong></a> ·
    <a href="#quick-start-build--run-from-source">Build from Source</a> ·
    <a href="#first-run-walkthrough-models--audio--recording--intelligence">First-Run Guide</a> ·
    <a href="CHANGELOG.md">Changelog</a> ·
    <a href="SECURITY.md">Security</a>
  </p>
</div>

---

Recall captures your meetings, transcribes them on-device, generates structured intelligence and summaries, links every decision and action item back to the exact spoken timestamp, and keeps everything searchable — without sending your meeting data to external servers unless you explicitly configure a cloud provider.

## Interface Preview

| Home Dashboard (Light) | Editorial Transcript Workspace (Dark) |
| --- | --- |
| ![Recall Home Dashboard Light Mode](docs/screenshots/home-light.png) | ![Recall Meeting Workspace Dark Mode](docs/screenshots/workspace-transcript-dark.png) |

<details>
<summary>More screenshots (Dark Home, Light Workspace Overview & Transcript)</summary>

| Home Dashboard (Dark) | Meeting Workspace Overview (Light) |
| --- | --- |
| ![Recall Home Dashboard Dark Mode](docs/screenshots/home-dark.png) | ![Recall Meeting Workspace Overview Light Mode](docs/screenshots/workspace-overview-light.png) |

</details>

## Download & Install

| Platform | Distribution | Integrity |
| --- | --- | --- |
| **Windows (x64)** | [Download `Recall.Desktop_0.4.0_x64-setup.exe` (NSIS) or `.msi`](https://github.com/nipungoel24/Recall/releases/latest) | Verified via [`SHA256SUMS.txt`](https://github.com/nipungoel24/Recall/releases/latest) + pinned FFmpeg SHA-256 |
| **macOS (Apple Silicon)** | Build from source via `./build-gpu.sh` (Metal GPU auto-enabled) | Prebuilt release gated until Recall-owned FFmpeg SHA-256 mirror is pinned |
| **Linux (x64)** | Build from source via `./build-gpu.sh` | Prebuilt release gated until Recall-owned FFmpeg SHA-256 mirror is pinned |

### Installing on Windows

1. Download **`Recall.Desktop_0.4.0_x64-setup.exe`** (recommended) or **`Recall.Desktop_0.4.0_x64_en-US.msi`** from [GitHub Releases](https://github.com/nipungoel24/Recall/releases/latest).
2. *(Optional)* Verify integrity against `SHA256SUMS.txt`:
   ```powershell
   Get-FileHash .\Recall.Desktop_0.4.0_x64-setup.exe -Algorithm SHA256
   ```
3. Run the installer and follow the [First-Run Walkthrough](#first-run-walkthrough-models--audio--recording--intelligence) to download your preferred local transcription and summary models.

> **Unsigned build note:** Community releases without commercial OS signing certificates may trigger a Windows SmartScreen prompt on first launch. Only download installers from `https://github.com/nipungoel24/Recall/releases` or build directly from source below.

## What Recall Does

- **Meeting recording & audio source selection** — choose your microphone and system audio loopback device (or record mic-only) with live Pause/Resume/Stop controls and crash recovery.
- **On-device speech-to-text** — run **Parakeet v3 (Lightning)** (real-time local ONNX) or **OpenAI Whisper** (`tiny` → `large-v3` GGML) completely offline after one-click download inside **Settings → Models**.
- **Built-in local AI & optional cloud summaries** — run local GGUF models (`Qwen 3.5`, `Gemma 3`) via the bundled `llama-helper` sidecar, connect **Ollama**, or opt into **Anthropic Claude**, **OpenAI**, **Groq**, **OpenRouter**, or any **OpenAI-compatible endpoint**.
- **Meeting Workspace with Provenance** — switch cleanly between **Overview**, **Summary**, **Transcript**, **Tasks**, **Notes** (rich BlockNote editor persisted to SQLite), and **Context**, with citations jumping straight to the exact spoken transcript line.
- **Calendar & Daily Brief** — browse meetings by date and synthesize a single end-of-day brief across all meetings on that day.
- **Context Memory** — group related meetings (by project, client, or initiative) and track durable facts, decisions, actions, and open questions across sessions.
- **Custom Templates** — customize summary structure with built-in and user-created JSON templates.
- **Import & Retranscribe** — import `.wav`, `.mp3`, `.m4a`, `.mp4`, or `.ogg` recordings via bundled FFmpeg and transcribe them locally.
- **Light / Dark / System theme** — WCAG AA verified contrast with reduced-motion support.

## First-Run Walkthrough (Models → Audio → Recording → Intelligence)

1. **Launch Recall Desktop** — SQLite initializes cleanly on first boot with zero setup errors.
2. **Download Local Models (`Settings → Models`)** —
   - **Transcription:** Download **Parakeet v3 (Lightning)** for real-time English speed, or any **Whisper** model (`tiny`, `base`, `small`, `medium`, `large-v3`) for 99+ languages. Click a downloaded model to activate it.
   - **Summarization:** Download a **Built-in AI** local GGUF model (`gemma3:1b`, `qwen3.5:2b`, `qwen3.5:4b`, `gemma3:4b`), or switch to **Ollama** / an optional cloud API in **Settings → Summary**.
3. **Select Audio Sources (`Settings → Recordings`)** — pick your Microphone and System Audio loopback output (or leave on System Default; mic-only recording works automatically).
4. **Record or Import** —
   - Click **Start Recording** from Home or the sidebar. Pause/Resume anytime, click **Recording in progress** in the sidebar to jump back from any view, then click **Stop** to finalize audio and open the Meeting Workspace.
   - Or click **Import Audio** in the sidebar to transcribe an existing audio/video file locally.
5. **Review & Act** — read the timestamped transcript, generate structured intelligence and summaries, capture rich notes in **Notes**, track **Tasks**, and group meetings into **Contexts**.

## Quick Start (Build & Run from Source)

### Prerequisites

| Platform | Requirements |
| --- | --- |
| **All** | [Git](https://git-scm.com/), [Node.js 22 LTS](https://nodejs.org/) (with `corepack` for `pnpm`), [Rust stable](https://rustup.rs/), [CMake](https://cmake.org/download/) |
| **Windows** | Windows 10/11 x64, [Visual Studio 2022 Build Tools](https://visualstudio.microsoft.com/visual-cpp-build-tools/) (*Desktop development with C++* + Windows SDK), [LLVM/Clang](https://releases.llvm.org/) at `C:\Program Files\LLVM\bin` |
| **macOS** | macOS 14.2+, Xcode Command Line Tools (`xcode-select --install`), Homebrew (`brew install cmake node`) |
| **Linux (Debian/Ubuntu)** | `sudo apt install build-essential cmake git curl wget file libwebkit2gtk-4.1-dev libxdo-dev libssl-dev libayatana-appindicator3-dev librsvg2-dev pkg-config` |

### 1. Clone & Install Dependencies

```bash
git clone --recurse-submodules https://github.com/nipungoel24/Recall.git
cd Recall/frontend
corepack enable
corepack pnpm install --frozen-lockfile
```

> If you already cloned without `--recurse-submodules`, run `git submodule update --init --recursive` from the repo root.

### 2. Run in Development Mode

The helper scripts automatically detect your GPU (CUDA / Metal / Vulkan / ROCm, or CPU fallback), compile the `llama-helper` sidecar, place it in `frontend/src-tauri/binaries/`, and start Tauri with hot reload:

```powershell
# Windows
cd frontend
.\dev-gpu.bat
```

```bash
# macOS / Linux
cd frontend
./dev-gpu.sh
```

### 3. Build a Local Desktop Installer

```powershell
# Windows (produces target/release/bundle/nsis/Recall Desktop_0.4.0_x64-setup.exe)
cd frontend
.\build-gpu.bat
```

```bash
# macOS / Linux
cd frontend
./build-gpu.sh
```

#### Manual Build Alternative (Portable CPU Profile, Windows PowerShell)

```powershell
cd frontend
corepack pnpm install --frozen-lockfile
cargo build --release -p llama-helper
New-Item -ItemType Directory -Force src-tauri\binaries | Out-Null
Copy-Item ..\target\release\llama-helper.exe src-tauri\binaries\llama-helper-x86_64-pc-windows-msvc.exe
corepack pnpm exec tauri build --bundles nsis,msi
```

See [docs/BUILDING.md](docs/BUILDING.md) and [docs/GPU_ACCELERATION.md](docs/GPU_ACCELERATION.md) for CUDA, Vulkan, Metal, ROCm, and Linux distro details.

## Privacy, Telemetry & Isolated Data Storage

Recall is **local-first, not network-free**:

- **Zero Telemetry:** Recall ships with no analytics provider, no usage-data collection, and no auto-updater feed. Application logs stay strictly on your device. See [PRIVACY_POLICY.md](PRIVACY_POLICY.md) and [SECURITY.md](SECURITY.md).
- **Model Downloads:** Local model weights are downloaded on demand (primarily from Hugging Face) so the installer stays lean and you only download models your hardware supports. Once downloaded, transcription and local summarization work completely offline. See [docs/RECALL_EXTERNAL_ASSETS.md](docs/RECALL_EXTERNAL_ASSETS.md).
- **Optional Cloud AI:** Cloud summary providers (`Anthropic`, `OpenAI`, `Groq`, `OpenRouter`, custom OpenAI-compatible endpoints) are never contacted unless you explicitly configure them and provide an API key.
- **Isolated from Legacy Meetily:** Recall uses its own Tauri identifier (`ai.recall.desktop`) and dedicated directories so it installs and runs cleanly alongside Meetily without modifying or deleting Meetily's database or recordings.

### Data Locations

| Platform | App Data / SQLite DB / Models | Default Recordings Folder |
| --- | --- | --- |
| **Windows** | `%APPDATA%\ai.recall.desktop\` | `%USERPROFILE%\Music\Recall Recordings` |
| **macOS** | `~/Library/Application Support/ai.recall.desktop/` | `~/Music/Recall Recordings` |
| **Linux** | `~/.config/ai.recall.desktop/` | `~/Music/Recall Recordings` |

> For isolated testing or multi-profile setups, set the `RECALL_DATA_DIR` environment variable before launching `recall`.

## Developer Verification Commands

### Frontend (Typecheck + Unit/Design Tests + Contract Audit)

```bash
cd frontend
corepack pnpm run verify
```

Or run individually:

```bash
corepack pnpm run typecheck      # tsc --noEmit
corepack pnpm run test           # 716 unit, accessibility, contrast & regression gates
corepack pnpm run test:contract  # 82 IPC & architecture contract checks
```

### Rust Backend

```bash
cd frontend/src-tauri
cargo fmt --all --check
cargo check --workspace
cargo clippy --workspace --all-targets
cargo test --lib
```

## Architecture

```text
Next.js 14 / React 18 / TypeScript (Static Export, Offline-Buildable)
                          ↓
                     Tauri 2 IPC
                          ↓
               Rust Core (frontend/src-tauri)
  ├── Audio capture & mixing (CPAL / WASAPI / CoreAudio / PipeWire)
  ├── On-device STT (whisper-rs + Parakeet ONNX Runtime)
  ├── Local LLM sidecar (llama-helper / llama.cpp) + Ollama / Cloud adapters
  ├── SQLite (WAL mode, migrations, provenance, Context Memory, FTS)
  └── FFmpeg audio import & encoding
```

Recall is a single self-contained Tauri 2 desktop application — no separate Python or HTTP backend server is required at runtime.

## Project Documentation

- [Architecture.md](Architecture.md) — system architecture and IPC boundaries
- [Design.md](Design.md) — semantic design tokens, accessibility, and typography
- [PRD.md](PRD.md) — product requirements and scope
- [CHANGELOG.md](CHANGELOG.md) — release history
- [CONTRIBUTING.md](CONTRIBUTING.md) — contributor workflow and required CI gates
- [SECURITY.md](SECURITY.md) — security architecture and vulnerability reporting
- [PRIVACY_POLICY.md](PRIVACY_POLICY.md) — local-first data handling policy
- [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md) — community standards

## License & Attribution

Licensed under the [MIT License](LICENSE.md).

Recall builds on work from the open-source [Meetily](https://github.com/Zackriya-Solutions/meetily) project by Zackriya Solutions. See [LICENSE.md](LICENSE.md) for full details.
