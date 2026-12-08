# Contributing to Recall

Thank you for your interest in contributing to **Recall**! This guide covers how to set up your environment, run verification gates, and submit clean pull requests.

## Branching & Pull Requests

- `main` is the primary development branch.
- Create a short-lived topic branch from `main` for each feature or fix (`feat/...`, `fix/...`, `docs/...`).
- Keep pull requests focused and include verification output (tests, typecheck, and screenshots for UI changes).

### Getting Started

1. Fork the repository on GitHub.
2. Clone your fork with submodules:
   ```bash
   git clone --recurse-submodules https://github.com/<YOUR_USERNAME>/Recall.git
   cd Recall
   ```
3. Install frontend dependencies:
   ```bash
   cd frontend
   corepack enable
   corepack pnpm install --frozen-lockfile
   ```
4. Launch the desktop app in development mode:
   ```powershell
   # Windows (auto-detects GPU and builds llama-helper sidecar)
   .\dev-gpu.bat
   ```
   ```bash
   # macOS / Linux
   ./dev-gpu.sh
   ```

## Required Verification Gates

Before opening a pull request, run both the frontend and Rust verification suites:

### Frontend (TypeScript, Regression Gates & Contract Audit)

```bash
cd frontend
corepack pnpm run verify
```

This runs:
- `tsc --noEmit` — zero TypeScript errors
- `node --test tests/lib/*.test.mjs` — design-system tokens, WCAG AA contrast, sidebar/shell accessibility, branding, privacy/telemetry, updater, recording readiness, and workspace provenance tests
- `node tests/contract/audit.mjs` — IPC and architecture contract checks

### Rust Backend

```bash
cd frontend/src-tauri
cargo fmt --all --check
cargo check --workspace
cargo clippy --workspace --all-targets
cargo test --lib
```

## Engineering Guidelines

- **Privacy & Local-First by Default:** Never introduce analytics, telemetry, or automatic cloud uploads. External cloud summarization providers must remain strictly opt-in.
- **Semantic Design Tokens Only:** Use the semantic CSS variables defined in `frontend/src/app/globals.css` (`bg-background`, `bg-surface`, `text-foreground`, `text-muted-foreground`, `border-border`, `text-primary`, etc.) rather than hardcoded raw palette colors, and maintain WCAG AA contrast in both Light and Dark themes.
- **Data Safety:** Database schema changes must use idempotent SQLite migrations with checksum coverage and never mutate legacy Meetily data directories.
- **Commit Messages:** Prefer Conventional Commits (`feat(scope): ...`, `fix(scope): ...`, `docs(scope): ...`, `test(scope): ...`).

## Reporting Issues

When filing a bug report, include:
- OS and hardware (CPU/GPU)
- Recall version and whether built from source or installed via local bundle
- Steps to reproduce, expected vs. actual behavior, and screenshots/logs if available
