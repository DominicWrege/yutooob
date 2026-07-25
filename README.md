# Yutooob

Alternative YouTube frontend — browse, search, and watch videos without the bloat.

**Status:** Phase 1 complete (proxy + search + video metadata). Playback coming in Phase 2.

## Quick Start

```bash
# 1. Install dependencies
pnpm install

# 2. Start both backend and frontend
pnpm dev
```

- **Backend** → http://localhost:3001 (API + proxy)
- **Frontend** → http://localhost:5173 (Vue SPA)

The frontend's Vite dev server proxies `/api` requests to the backend automatically.

## Project Structure

```
yutooob/
├── packages/
│   ├── backend/          Hono + YouTube.js API server
│   │   ├── src/
│   │   │   ├── routes/       proxy.ts (CORS bypass), youtube.ts (search + video)
│   │   │   ├── services/     youtube.ts (Innertube singleton)
│   │   │   └── lib/          normalize.ts (response normalization)
│   │   └── openapi.yaml      OpenAPI 3.1 specification
│   │
│   └── frontend/         Vue 3 + Vite + shadcn-vue SPA
│       └── src/
│           ├── components/   layout/, video/, ui/ (shadcn)
│           ├── pages/        HomePage, WatchPage
│           ├── composables/  useYouTube
│           └── lib/          api.ts, utils.ts
│
├── DESIGN.md             Architecture & design decisions
├── AGENTS.md             Tool rules for contributors
└── pnpm-workspace.yaml
```

## Commands

All commands run from the repo root.

| Task | Command |
|---|---|
| Install dependencies | `pnpm install` |
| Start dev servers | `pnpm dev` |
| Backend only | `pnpm dev:backend` |
| Frontend only | `pnpm dev:frontend` |
| Type-check everything | `pnpm typecheck` |
| Build for production | `pnpm build` |
| DB migration | `pnpm db:push` |

## Architecture

```
Browser ──→ Frontend (Vue 3, :5173)
                │
                │  /api/*  (Vite proxy in dev, same-origin in prod)
                ▼
           Backend (Hono, :3001)
                │
                ├── /api/auth/*         (future: user accounts)
                ├── /api/subscriptions/* (future: channel subs)
                ├── /api/youtube/*       YouTube.js → InnerTube API
                └── /api/proxy/*         CORS bypass → googlevideo, ytimg
```

- **Metadata** (search, video info): Backend uses YouTube.js to call InnerTube, normalizes responses, returns clean JSON.
- **Media** (thumbnails, video segments): Frontend requests go through the proxy to bypass CORS.
- **SABR/UMP streaming** (Phase 2): googlevideo client in the browser communicates with YouTube's SABR endpoints via the proxy.

## Tech Stack

| Layer | Tech |
|---|---|
| Frontend | Vue 3.5, Vite 8, Tailwind CSS 4, shadcn-vue 2.8, Pinia, Vue Router, VueUse |
| Backend | Hono 4, YouTube.js 17.2, TypeScript, Zod |
| Database | Turso (`@tursodatabase/database`) via Drizzle ORM (Phase 3) |
| Streaming | googlevideo + Shaka Player — SABR/UMP (Phase 2) |

## API

See [`packages/backend/openapi.yaml`](packages/backend/openapi.yaml) for the full OpenAPI 3.1 specification.

Current endpoints:

| Method | Path | Description |
|---|---|---|
| `GET` | `/api/youtube/search?q=` | Search YouTube |
| `GET` | `/api/youtube/video/:id` | Video metadata |
| `ALL` | `/api/proxy/*?__host=` | CORS proxy for YouTube CDNs |
| `GET` | `/api/health` | Health check |

## Requirements

- **Node.js** ≥ 22
- **pnpm** ≥ 9 (install: `corepack enable && corepack prepare pnpm@latest --activate`)
