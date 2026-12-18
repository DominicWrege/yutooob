# AGENTS.md — Yutooob

## Package Manager

- **Use `pnpm` exclusively.** Never use `npm` or `yarn`.
- All `npx <tool>` invocations **must** be `pnpx <tool>` instead.
  `pnpx` resolves against the workspace's lockfile and dependency graph;
  `npx` may pull a different version from the global cache, causing
  duplicate installs and version mismatches.
- Install dependencies with: `pnpm add -C packages/<name> <pkg>`
- Install dev dependencies with: `pnpm add -C packages/<name> -D <pkg>`
- The backend runs on Bun (dev and production); keep using pnpm as the package
  manager. Node is still used for builds, type checking, Vite, and Playwright.

## Repository Structure

```
yutooob/
├── packages/
│   ├── backend/       ← Hono + YouTube.js API server
│   ├── frontend/      ← Vue 3 + Vite + shadcn-vue SPA
│   ├── desktop/       ← Tauri shell + Bun sidecar packaging
│   └── android/       ← WebView shell + on-device Bun backend
├── pnpm-workspace.yaml
├── tsconfig.base.json
├── docs/DESIGN.md
└── AGENTS.md
```

## Common Commands

All commands run from the repo root.

| Task | Command |
|---|---|
| Install everything | `pnpm install` |
| Dev (backend + frontend) | `pnpm dev` |
| Dev backend only | `pnpm dev:backend` |
| Dev frontend only | `pnpm dev:frontend` |
| Dev identity provider (local OIDC) | `pnpm dev:idp` |
| Desktop app (Tauri, starts the Bun backend) | `pnpm desktop:dev` |
| Build desktop app (AppImage on Linux, NSIS on Windows) | `pnpm desktop:build` |
| Build Android APK from Nix | `nix build .#android-apk` |
| Android dev shell (SDK, JDK, Bun Android binaries) | `nix develop .#android` |
| Build Android APK in the Android dev shell | `just android-build` |
| Cut a desktop release | `just release major\|minor\|patch` |
| Type-check both | `pnpm typecheck` |
| Type-check backend | `pnpm typecheck:backend` |
| Type-check frontend | `pnpm typecheck:frontend` |
| Lint both | `pnpm lint` |
| Lint backend | `pnpm lint:backend` |
| Lint frontend | `pnpm lint:frontend` |
| Format both | `pnpm format` |
| Check formatting | `pnpm format:check` |
| Build both | `pnpm build` |
| Run the whole gate in Nix (types, lint, format, build, e2e) | `nix flake check` |
| Dev shell with Node, Bun, Rust/Tauri, pnpm and Chromium | `nix develop` |
| Install the CI toolchain versions with mise (optional) | `mise install` |
| DB migration push | `pnpm db:push` |
| DB studio (UI) | `pnpm db:studio` |
| Add shadcn component | `pnpx shadcn-vue@latest add <name> -y` (from `packages/frontend`) |

## Commits

- Messages use **scoped style**, not Conventional Commits.
  Format: `<scope>: <description>`. Examples:
  - `backend: Add rate limiting to proxy`
  - `frontend: Fix VideoCard thumbnail overflow`
  - `Pin TypeScript to 5.7`
  - `ci: Fix it`
  - `agents: Update AGENTS.md`
- Lowercase after the colon, imperative mood, no period at the end.
