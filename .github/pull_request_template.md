## Description
<!-- Briefly describe what this PR changes and why. -->

## Related Issue
<!-- Link the issue this PR addresses (e.g., "Fixes #123"). -->

## Type of Change
- [ ] Bug fix
- [ ] New feature
- [ ] UI / Design System update
- [ ] Documentation / CI update
- [ ] Refactor / Performance improvement

## Verification
- [ ] `cd frontend && corepack pnpm run verify` (`tsc --noEmit`, 716 frontend tests, 82 contract checks)
- [ ] `cd frontend/src-tauri && cargo fmt --all --check && cargo test --lib`
- [ ] Tested manually in Recall Desktop (Light & Dark mode if UI changed)

## Checklist
- [ ] Branch is up to date with `main`
- [ ] Uses semantic design tokens only (no hardcoded raw palette classes)
- [ ] Preserves zero-telemetry and local-first privacy guarantees
- [ ] Documentation (`README.md`, `CHANGELOG.md`) updated if needed

## Screenshots (if UI changed)
<!-- Attach Light and Dark mode screenshots where applicable. -->
