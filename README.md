# Yutooob

Alternative YouTube frontend — browse, search, and watch videos without the bloat.

**Status:** Phases 1–2 complete — proxy, search, video metadata, and SABR playback. Auth/subscriptions (Phases 3–4) not started.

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
│   │   │   ├── routes/       proxy.ts (same-origin CORS proxy), youtube.ts
│   │   │   ├── services/     youtube.ts (Innertube singleton)
│   │   │   └── lib/          normalize.ts (response normalization)
│   │   └── openapi.yaml      OpenAPI 3.1 specification
│   │
│   ├── frontend/         Vue 3 + Vite + shadcn-vue SPA
│   │   └── src/
│   │       ├── components/   layout/, video/, ui/ (shadcn)
│   │       ├── pages/        HomePage, SearchPage, WatchPage
│   │       ├── composables/  useYouTube, useInnertube, useYoutubePlayer
│   │       ├── streaming/    ShakaPlayerAdapter.ts (SABR ⇄ Shaka bridge)
│   │       └── lib/          api.ts, utils.ts
│   │
│   └── proxy/            Legacy standalone companion proxy (unused by the app)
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
| Lint / format | `pnpm lint` · `pnpm format` |
| Build for production | `pnpm build` |
| End-to-end tests (Playwright) | `pnpm test` |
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
- **Media** (thumbnails, video segments): fetched through `/api/proxy`, so the browser only ever sees same-origin URLs.
- **SABR/UMP streaming**: googlevideo runs in the browser, talks to YouTube's SABR endpoints through `/api/proxy`, and feeds decoded segments to Shaka Player.

## Tech Stack

| Layer | Tech |
|---|---|
| Frontend | Vue 3.5, Vite 8, Tailwind CSS 4, shadcn-vue 2.8, Pinia, Vue Router, VueUse |
| Backend | Hono 4, YouTube.js 18.3, TypeScript, Zod |
| Database | Turso (`@tursodatabase/database`) via Drizzle ORM (Phase 3) |
| Streaming | googlevideo 5 + Shaka Player 4.16 (see note below) |

> **Why Shaka 4, not 5?** Shaka 5 resolves the scheme plugin *before* async request
> filters run. googlevideo's SABR adapter relies on a request filter rewriting
> `sabr://` URIs, which Shaka 5 turns into `UNSUPPORTED_SCHEME` (error 1000).
> Playback therefore stays on Shaka 4.16 (the version kira uses) until the adapter
> can register a first-class `sabr` scheme.

## API

See [`packages/backend/openapi.yaml`](packages/backend/openapi.yaml) for the full OpenAPI 3.1 specification.

Current endpoints:

| Method | Path | Description |
|---|---|---|
| `GET` | `/api/youtube/search?q=` | Search YouTube |
| `GET` | `/api/youtube/video/:id` | Video metadata |
| `GET` | `/api/youtube/streaming/:id` | SABR streaming config |
| `ALL` | `/api/proxy/*?__host=` | Same-origin CORS proxy for YouTube CDNs |
| `GET` | `/api/health` | Health check |

## Requirements

- **Node.js** ≥ 22
- **pnpm** ≥ 9 (install: `corepack enable && corepack prepare pnpm@latest --activate`)
