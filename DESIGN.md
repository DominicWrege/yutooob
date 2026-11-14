# Yutooob — Design Document

> Alternative YouTube frontend using YouTube.js, Vue 3, Tailwind CSS 4, VueUse, and shadcn-vue.

---

## 1. Project Overview

**Yutooob** is a self-hosted alternative frontend for YouTube. It consists of:

- A **TypeScript backend** that acts as a YouTube proxy (required for YouTube.js browser usage), manages user accounts, and handles channel subscriptions.
- A **TypeScript frontend** built with Vue 3 + Vite, styled with Tailwind CSS 4 + shadcn-vue, using VueUse for composable utilities.

Inspiration: [kira](https://github.com/LuanRT/kira) — the official YouTube.js demo frontend.

### Core Features

| Feature | Description |
|---|---|
| YouTube proxy | CORS bypass so the browser can reach InnerTube and googlevideo CDN endpoints |
| Video browsing | Trending, search, channel pages |
| Video playback | SABR/UMP streaming via googlevideo + Shaka Player, proxied through the backend |
| User accounts | Register, login, JWT-based sessions |
| Channel subscriptions | Subscribe/unsubscribe to channels; subscription-only video feed |
| Dark mode | Via Tailwind CSS 4 `dark:` variant + VueUse `useDark` |

---

## 2. Repository Structure

```
yutooob/
├── DESIGN.md                  ← this document
├── package.json               ← root workspace config (pnpm workspaces)
├── pnpm-workspace.yaml        ← pnpm workspace definition
├── tsconfig.base.json         ← shared TypeScript settings
│
├── packages/
│   ├── backend/               ← backend server
│   │   ├── package.json
│   │   ├── tsconfig.json
│   │   ├── openapi.yaml         ← OpenAPI 3.1 specification
│   │   ├── src/
│   │   │   ├── index.ts           ← entry point (Hono or Express server)
│   │   │   ├── config.ts          ← env / config loading
│   │   │   ├── db/
│   │   │   │   ├── schema.ts      ← Drizzle ORM schema
│   │   │   │   ├── migrations/    ← SQL migration files
│   │   │   │   └── index.ts       ← db connection + client
│   │   │   ├── routes/
│   │   │   │   ├── auth.ts        ← /api/auth/*
│   │   │   │   ├── subscriptions.ts ← /api/subscriptions/*
│   │   │   │   ├── youtube.ts     ← /api/youtube/* (curated YouTube data)
│   │   │   │   └── proxy.ts       ← /api/proxy/* (CORS bypass)
│   │   │   ├── services/
│   │   │   │   ├── youtube.ts     ← YouTube.js session management
│   │   │   │   └── feed.ts        ← subscription feed builder
│   │   │   ├── middleware/
│   │   │   │   └── auth.ts        ← JWT verification middleware
│   │   │   └── lib/
│   │   │       ├── jwt.ts         ← token creation/validation
│   │   │       └── password.ts    ← argon2id hashing
│   │   └── drizzle.config.ts
│   │
│   └── frontend/              ← Vue 3 SPA
│       ├── package.json
│       ├── tsconfig.json
│       ├── vite.config.ts
│       ├── index.html
│       ├── components.json     ← shadcn-vue config
│       ├── src/
│       │   ├── main.ts
│       │   ├── App.vue
│       │   ├── style.css       ← @import "tailwindcss"
│       │   ├── router/
│       │   │   └── index.ts    ← Vue Router routes
│       │   ├── stores/         ← Pinia stores
│       │   │   ├── auth.ts
│       │   │   ├── subscriptions.ts
│       │   │   └── player.ts
│       │   ├── composables/    ← VueUse + custom composables
│       │   │   ├── useApi.ts
│       │   │   ├── useInfiniteScroll.ts
│       │   │   └── useYoutubePlayer.ts
│       │   ├── streaming/      ← SABR player adapter bridge
│       │   │   └── ShakaPlayerAdapter.ts
│       │   ├── components/
│       │   │   ├── ui/         ← shadcn-vue components (auto-generated)
│       │   │   ├── layout/
│       │   │   │   ├── Navbar.vue
│       │   │   │   ├── Sidebar.vue
│       │   │   │   └── PageLayout.vue
│       │   │   ├── video/
│       │   │   │   ├── VideoCard.vue
│       │   │   │   ├── VideoGrid.vue
│       │   │   │   └── VideoPlayer.vue
│       │   │   ├── channel/
│       │   │   │   ├── ChannelHeader.vue
│       │   │   │   └── SubscribeButton.vue
│       │   │   └── auth/
│       │   │       ├── LoginForm.vue
│       │   │       └── RegisterForm.vue
│       │   ├── pages/
│       │   │   ├── HomePage.vue
│       │   │   ├── SearchPage.vue
│       │   │   ├── WatchPage.vue
│       │   │   ├── ChannelPage.vue
│       │   │   ├── SubscriptionsPage.vue
│       │   │   ├── LoginPage.vue
│       │   │   └── SettingsPage.vue
│       │   ├── lib/
│       │   │   ├── api.ts          ← typed fetch wrapper
│       │   │   └── utils.ts        ← formatting helpers (duration, views, etc.)
│       │   └── types/
│       │       └── index.ts        ← shared TypeScript types
│       └── public/
│           └── favicon.svg
```

---

## 3. Technology Stack

### Backend

| Technology | Version | Purpose |
|---|---|---|
| **TypeScript** | 5.x | Language |
| **Hono** | 4.x | HTTP framework (lightweight, fast, great TypeScript support) |
| **YouTube.js** | ^18.3 | InnerTube client — search, video info, channels |
| **Drizzle ORM** | latest (rc) | Type-safe SQL ORM (via `drizzle-orm/tursodatabase/database`) |
| **@tursodatabase/database** | latest | Turso native SQLite driver — embedded file DB for dev, cloud-scalable for production |
| **argon2** | latest | Password hashing (argon2id variant) |
| **jsonwebtoken** | latest | JWT creation and verification |
| **zod** | latest | Request/response validation |
| **pino** | ^10 | Structured JSON logger (pretty-printed in dev) |
| **tsx** | latest | TypeScript execution (dev + production) |

**Why Hono over Express/Fastify?** Hono is lighter, has built-in Zod integration via `@hono/zod-validator`, excellent streaming support (useful for proxying video segments), and a clean middleware API. It also runs on Node, Deno, and Bun — giving deployment flexibility.

**Why Turso over better-sqlite3?** For local development, `@tursodatabase/database` works just like SQLite — a single file, zero config. For production, you can point it at a Turso Cloud database for distributed read replicas, edge caching, and horizontal scale — without changing a line of query code. Drizzle ORM abstracts the connection via `drizzle-orm/tursodatabase/database`, so migration between local file and cloud is a config change.

### Frontend

| Technology | Version | Purpose |
|---|---|---|
| **Vue** | ^3.5 | UI framework |
| **Vite** | ^6 | Build tool |
| **TypeScript** | 5.x | Language |
| **Tailwind CSS** | ^4 | Utility-first CSS (via `@tailwindcss/vite` plugin) |
| **shadcn-vue** | latest | Component primitives (Button, Card, Dialog, etc.) |
| **VueUse** | latest | Composition utilities (useDark, useFetch, useInfiniteScroll, useMediaQuery) |
| **Vue Router** | ^4 | Client-side routing |
| **Pinia** | ^2 | State management |
| **Shaka Player** | ^4.16 (pinned) | Media playback engine (audio/video decode + rendering) |
| **googlevideo** | ^5.0 | SABR/UMP streaming protocol — streaming adapter, UMP parser, protobuf types |
| **Lucide Vue** | latest | Icons (comes with shadcn-vue) |

**Why Shaka Player + googlevideo together?** googlevideo handles YouTube's proprietary SABR/UMP streaming protocol (Server-Adaptive Bitrate over Universal Media Protocol). It provides `SabrStreamingAdapter` (the orchestrator) and `SabrUmpProcessor` (the binary UMP parser). Shaka Player provides the media playback engine — decoding, rendering, adaptive bitrate decisions, and UI controls. A custom `ShakaPlayerAdapter` (implementing googlevideo's `SabrPlayerAdapter` interface) bridges the two: it registers custom scheme handlers in Shaka's networking engine, intercepts segment requests, feeds UMP responses through the processor, and returns clean media data to Shaka. This is the exact architecture used by kira.

> **Shaka is pinned to 4.16 on purpose.** Shaka 5 resolves the scheme plugin
> synchronously, before async request filters run. googlevideo's SABR adapter
> depends on a request filter rewriting `sabr://` URIs to the real Server ABR URL,
> so on Shaka 5 that URI reaches the networking engine as an unknown scheme and
> fails with `UNSUPPORTED_SCHEME` (code 1000). Moving to Shaka 5 requires the
> adapter to register a first-class `sabr` scheme instead.

---

## 4. Backend Architecture

### 4.1 YouTube Proxy (`/api/proxy/*`)

The proxy is the critical piece that makes YouTube.js work from a browser.

**How it works (standard YouTube.js proxy pattern):**

1. The browser-side YouTube.js is configured with a custom `fetch` function.
2. That custom `fetch` rewrites requests like `https://www.youtube.com/youtubei/v1/player?...` into `http://localhost:3001/api/proxy?__host=www.youtube.com` with the original path as the proxy path suffix.
3. The backend reconstructs the real URL, copies relevant headers (User-Agent, Content-Type, etc.), forwards the request to YouTube, and returns the response with CORS headers.

**Backend proxy handler pseudocode:**

```typescript
// routes/proxy.ts
app.all('/api/proxy/*', async (c) => {
  const host = c.req.query('__host')      // e.g. "www.youtube.com"
  const proxyPath = c.req.path.replace('/api/proxy', '')
  const realUrl = `https://${host}${proxyPath}${c.req.url.includes('?') ? '?' + new URL(c.req.url).searchParams.toString() : ''}`

  const headers = new Headers(c.req.raw.headers)
  headers.set('Origin', `https://${host}`)
  headers.set('Referer', `https://${host}/`)
  headers.delete('Host')

  const response = await fetch(realUrl, {
    method: c.req.method,
    headers,
    body: c.req.method !== 'GET' && c.req.method !== 'HEAD'
      ? await c.req.arrayBuffer()
      : undefined,
    redirect: 'follow',
  })

  // Add CORS headers
  const resHeaders = new Headers(response.headers)
  resHeaders.set('Access-Control-Allow-Origin', '*')
  resHeaders.set('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS')
  resHeaders.set('Access-Control-Allow-Headers', '*')

  return new Response(response.body, {
    status: response.status,
    headers: resHeaders,
  })
})
```

**What it proxies:**
- `www.youtube.com` — InnerTube API (`/youtubei/v1/*`)
- `googlevideo.com` — SABR/UMP streaming endpoints + video/audio segments
- `i.ytimg.com` — Thumbnails and channel avatars
- `youtubei.googleapis.com` — Alternative InnerTube endpoint

### 4.2 YouTube.js Service

The backend maintains a server-side YouTube.js `Innertube` session.

```typescript
// services/youtube.ts
import { Innertube } from 'youtubei.js'

let innertube: Innertube | null = null

export async function getInnertube(): Promise<Innertube> {
  if (!innertube) {
    innertube = await Innertube.create({
      generate_session_locally: true,  // faster startup
      enable_session_cache: true,
      cache: new DrizzleCache(db),     // persist session to SQLite
    })
  }
  return innertube
}
```

**Session caching:** YouTube.js sessions are serialisable. A `DrizzleCache` implementation stores the session blob in the `youtube_sessions` table, keyed by library version. On restart, the cached session is restored, avoiding a fresh session negotiation.

**Exposed operations (wrapped as API endpoints):**

| Endpoint | YouTube.js call | Description |
|---|---|---|
| `GET /api/youtube/search?q=...` | `innertube.search(q)` | Search videos/channels |
| `GET /api/youtube/video/:id` | `innertube.getInfo(id)` | Video metadata + streaming data |
| `GET /api/youtube/channel/:id` | `innertube.getChannel(id)` | Channel metadata |
| `GET /api/youtube/channel/:id/videos` | `innertube.getChannel(id).getVideos()` | Channel uploads |
| `GET /api/youtube/trending` | `innertube.getTrending()` | Trending feed |
| `GET /api/youtube/home` | `innertube.getHomeFeed()` | Home feed (recommendations) |
| `GET /api/youtube/comments/:videoId` | `innertube.getComments(videoId)` | Video comments |
| `GET /api/youtube/streaming/:videoId` | `innertube.getInfo(id)` → extract SABR config | SABR streaming parameters (server URL, ustreamer config, formats, PO token) |

**Response normalisation:** Each endpoint normalises the parsed YouTube.js response into a clean JSON structure that the frontend can consume directly. This avoids leaking InnerTube internals to the client and makes the frontend resilient to YouTube.js parser changes.

### 4.3 User System

#### Database Schema (Drizzle ORM, SQLite)

**Connection setup** (`src/db/index.ts`):

```typescript
import 'dotenv/config';
import { drizzle } from 'drizzle-orm/tursodatabase/database';

// Local dev: uses DATABASE_PATH (e.g. './data/yutooob.db')
// Production: swap to Turso Cloud URL + auth token
const db = drizzle(process.env.DATABASE_PATH!);

export { db };
```

**Drizzle config** (`drizzle.config.ts`):

```typescript
import 'dotenv/config';
import { defineConfig } from 'drizzle-kit';

export default defineConfig({
  out: './drizzle',
  schema: './src/db/schema.ts',
  dialect: 'sqlite',
  dbCredentials: {
    url: process.env.DATABASE_PATH!,
  },
});
```

**SQL DDL** (for reference; actual schema defined as Drizzle schema objects):

```sql
-- Users table
CREATE TABLE users (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  email         TEXT NOT NULL UNIQUE,
  username      TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  created_at    TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at    TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Subscriptions table
CREATE TABLE subscriptions (
  id                INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id           INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  channel_id        TEXT NOT NULL,      -- YouTube channel ID (e.g. "UCXuqSBlHAE6Xw-yeJA0Tunw")
  channel_name      TEXT NOT NULL,      -- denormalised for display without fetching
  channel_thumbnail TEXT,               -- denormalised channel avatar URL
  created_at        TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(user_id, channel_id)
);

-- Cached YouTube.js session
CREATE TABLE youtube_sessions (
  key        TEXT PRIMARY KEY,
  data       BLOB NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Refresh tokens (for JWT rotation)
CREATE TABLE refresh_tokens (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token      TEXT NOT NULL UNIQUE,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
```

#### Auth Endpoints

| Method | Path | Body | Response | Notes |
|---|---|---|---|---|
| `POST` | `/api/auth/register` | `{ email, username, password }` | `{ user, accessToken, refreshToken }` | Hash password with argon2id (memory=19456 KiB, time=2, parallelism=1) |
| `POST` | `/api/auth/login` | `{ email, password }` | `{ user, accessToken, refreshToken }` | Verify argon2id hash |
| `POST` | `/api/auth/refresh` | `{ refreshToken }` | `{ accessToken, refreshToken }` | Rotate refresh token |
| `GET` | `/api/auth/me` | — (Authorization header) | `{ user }` | Verify JWT |

**JWT details:**
- **Access token**: 15-minute expiry, contains `{ sub: userId, username }`
- **Refresh token**: 7-day expiry, opaque random string, stored hashed in DB
- Sent as `Authorization: Bearer <accessToken>`

#### Middleware

```typescript
// middleware/auth.ts
// Validates JWT from Authorization header, injects `c.set('userId', ...)`
// Two variants:
//   requireAuth   → returns 401 if no valid token
//   optionalAuth  → sets userId if token present, continues either way
```

### 4.4 Subscription System

#### Endpoints

| Method | Path | Auth | Description |
|---|---|---|---|
| `GET` | `/api/subscriptions` | required | List user's subscribed channels |
| `POST` | `/api/subscriptions` | required | Subscribe to a channel `{ channelId, channelName, channelThumbnail }` |
| `DELETE` | `/api/subscriptions/:channelId` | required | Unsubscribe from a channel |
| `GET` | `/api/subscriptions/feed` | required | Recent videos from all subscribed channels |

#### Subscription Feed Algorithm

```
1. Query all channel_ids the user is subscribed to
2. For each channel, call innertube.getChannel(channelId).getVideos()
3. Merge all video lists, sort by publish date descending
4. Paginate (cursor-based, 30 videos per page)
5. Cache result for 5 minutes (avoids hammering YouTube on repeated requests)
```

**Performance concern:** Fetching videos from many channels can be slow. Mitigations:
- Limit the feed to the 50 most recently active subscriptions
- Parallelise channel fetches (Promise.all with a concurrency limit of 5)
- Cache individual channel video lists for 5 minutes
- Return a loading state to the frontend; the frontend polls until ready

**Alternative approach:** Instead of fetching all channel videos, we can use YouTube's "subscriptions" browse endpoint, which returns a unified feed. YouTube.js exposes this via `innertube.getSubscriptionsFeed()`. However, this requires an authenticated (logged-in) YouTube session with OAuth, which is more complex. For v1, the channel-by-channel approach is simpler and avoids YouTube OAuth entirely.

### 4.5 SABR/UMP Streaming Flow

YouTube's SABR (Server-Adaptive Bitrate) protocol streams video over UMP (Universal Media Protocol) — a binary format with content type `application/vnd.yt-ump`. Unlike DASH (which uses separate audio/video manifests with independent segment requests), SABR delivers audio+video interleaved in a single streaming response per segment, with the server selecting bitrates adaptively based on client-reported buffer state.

**Backend's role — provide the SABR configuration:**

```
1. Frontend calls GET /api/youtube/streaming/:videoId
2. Backend calls innertube.getInfo(videoId)
3. Backend extracts streaming data from the player response:
   - serverAbrStreamingUrl  → the SABR endpoint on googlevideo
   - ustreamerConfig         → encryption/streaming parameters
   - formats (adaptive)      → available audio/video format list
   - poToken                 → proof-of-origin token (if needed)
4. Backend returns a JSON payload with these fields
```

**Frontend's role — run the SABR client:**

```
5. Frontend creates a SabrStreamingAdapter with the backend's config
6. Frontend creates a ShakaPlayerAdapter (custom bridge to Shaka)
7. SabrStreamingAdapter.attach(shakaPlayer)
   → registers request/response interceptors in Shaka's NetworkingEngine
8. Shaka Player requests a manifest → intercepted → SABR handshake
9. Subsequent segment requests are intercepted:
   a. Request interceptor builds a VideoPlaybackAbrRequest protobuf
      (including ABR state, buffered ranges, streamer context)
   b. POSTs to the server ABR URL through the proxy
   c. Response interceptor detects content-type: application/vnd.yt-ump
   d. Creates a SabrUmpProcessor, feeds the response stream chunk-by-chunk
   e. UMP parser extracts MEDIA_HEADER, MEDIA, MEDIA_END parts
   f. When segment is complete → returned as clean media data to Shaka
   g. Response stream is aborted early (saves bandwidth)
10. Shaka plays the decoded audio/video normally
```

**Proxy considerations for UMP:** The proxy must pass through the binary UMP response body unchanged. Since UMP uses `application/vnd.yt-ump` content type, the proxy only needs to add CORS headers — no transformation required. The streaming adapter also posts protobuf request bodies (`VideoPlaybackAbrRequest`) to the SABR endpoint, which the proxy forwards verbatim.

**Key architectural insight:** The backend is *not* involved in the streaming data path — it only provides the initial SABR configuration. All segment requests go directly from the browser (through the proxy) to googlevideo's SABR endpoints. This keeps backend load minimal during playback.

### 4.6 API Specification

The complete API is formalised as an OpenAPI 3.1 document at [`packages/backend/openapi.yaml`](packages/backend/openapi.yaml). It covers all endpoints across four tag groups:

| Tag | Endpoints |
|---|---|
| **Auth** | `POST /api/auth/register`, `POST /api/auth/login`, `POST /api/auth/refresh`, `GET /api/auth/me` |
| **Subscriptions** | `GET/POST /api/subscriptions`, `DELETE /api/subscriptions/{channelId}`, `GET /api/subscriptions/feed` |
| **YouTube** | `GET /api/youtube/search`, `/video/{id}`, `/channel/{id}`, `/channel/{id}/videos`, `/trending`, `/home`, `/comments/{videoId}`, `/streaming/{videoId}` |
| **Proxy** | `ALL /api/proxy/{+path}` — CORS bypass for YouTube CDNs |

All paginated endpoints return a `PaginatedResponse` envelope with a `continuation` cursor. Authenticated endpoints require `Authorization: Bearer <accessToken>`.

---

## 5. Frontend Architecture

### 5.1 Route Design

| Path | Page | Auth | Description |
|---|---|---|---|
| `/` | `HomePage` | optional | Trending feed (or subscription feed if logged in) |
| `/search` | `SearchPage` | no | Search results (`?q=...`) |
| `/watch` | `WatchPage` | no | Video player (`?v=videoId`) |
| `/channel/:id` | `ChannelPage` | no | Channel page with video list |
| `/subscriptions` | `SubscriptionsPage` | required | Manage subscriptions + subscription feed |
| `/login` | `LoginPage` | no | Login form |
| `/register` | `RegisterPage` | no | Registration form |
| `/settings` | `SettingsPage` | required | User preferences |

### 5.2 Component Tree

```
App.vue
├── Navbar.vue
│   ├── SearchBar (shadcn Input + Command palette for suggestions)
│   ├── ThemeToggle (VueUse useDark)
│   └── UserMenu (shadcn DropdownMenu)
│       ├── "My Subscriptions" link
│       ├── "Settings" link
│       └── "Logout" button
│
├── Sidebar.vue (collapsible)
│   ├── Home link
│   ├── Trending link
│   ├── Subscriptions link (if logged in)
│   └── Subscribed channel list (compact)
│
└── <RouterView>
    ├── HomePage.vue
    │   └── VideoGrid.vue
    │       └── VideoCard.vue × N
    │           ├── Thumbnail (shadcn AspectRatio)
    │           ├── Duration badge
    │           ├── Title
    │           ├── Channel name + avatar
    │           └── View count + publish date
    │
    ├── WatchPage.vue
    │   ├── VideoPlayer.vue (Shaka Player container)
    │   ├── Video title + metadata
    │   ├── Channel info + SubscribeButton.vue
    │   └── CommentSection (future)
    │
    ├── SearchPage.vue
    │   ├── Search filters (chips/tabs: All, Videos, Channels)
    │   └── VideoGrid.vue (or Channel list, depending on filter)
    │
    ├── ChannelPage.vue
    │   ├── ChannelHeader.vue
    │   │   ├── Banner image
    │   │   ├── Avatar
    │   │   ├── Channel name + handle
    │   │   ├── Subscriber count
    │   │   └── SubscribeButton.vue
    │   └── VideoGrid.vue (channel uploads)
    │
    ├── SubscriptionsPage.vue
    │   ├── Tabs: "Feed" | "Manage Channels"
    │   ├── Feed tab → VideoGrid.vue
    │   └── Manage tab → channel list with unsubscribe buttons
    │
    ├── LoginPage.vue
    │   └── LoginForm.vue (shadcn Form + Input + Button)
    │
    └── RegisterPage.vue
        └── RegisterForm.vue (shadcn Form + Input + Button)
```

### 5.3 State Management (Pinia)

#### `authStore`
```typescript
interface AuthState {
  user: User | null
  accessToken: string | null
  refreshToken: string | null
  isAuthenticated: ComputedRef<boolean>
}
// Actions: login(), register(), logout(), refreshToken(), fetchMe()
// Persisted to localStorage via pinia-plugin-persistedstate
```

#### `subscriptionsStore`
```typescript
interface SubscriptionsState {
  channels: ChannelSubscription[]
  feed: Video[]
  feedLoading: boolean
}
// Actions: fetchSubscriptions(), subscribe(), unsubscribe(),
//          fetchFeed(), isSubscribed(channelId)
```

#### `playerStore`
```typescript
interface PlayerState {
  currentVideo: VideoDetails | null
  isPlaying: boolean
  volume: number
  quality: string
}
```

### 5.4 Composables

| Composable | Based on | Purpose |
|---|---|---|
| `useApi()` | Custom (fetch wrapper) | Typed API calls to backend, auto-attaches JWT |
| `useYouTube()` | Custom | Wraps `/api/youtube/*` endpoints |
| `useInfiniteScroll()` | VueUse `useInfiniteScroll` | Load more videos on scroll |
| `useYoutubePlayer()` | Custom (Shaka + googlevideo wrapper) | Initialise Shaka, wire ShakaPlayerAdapter + SabrStreamingAdapter, handle playback events |
| `useDark()` | VueUse `useDark` | Dark mode toggle, synced to localStorage + `<html>` class |
| `useMediaQuery()` | VueUse `useMediaQuery` | Responsive breakpoints for grid layout |
| `useFormatDuration()` | Custom | Format ISO 8601 / seconds → "12:34" |
| `useFormatCount()` | Custom | Format view counts → "1.2M views" |
| `useFormatDate()` | Custom | Relative dates → "3 days ago" |

### 5.5 Video Player Integration (SABR via googlevideo)

The player integration has three layers:

**Layer 1: ShakaPlayerAdapter** (implements `SabrPlayerAdapter` from googlevideo)

This is a custom class living in `src/streaming/ShakaPlayerAdapter.ts`. It bridges Shaka's networking engine to the SABR protocol. Based on googlevideo's [reference implementation](https://github.com/LuanRT/googlevideo/blob/main/examples/sabr-shaka-example/src/ShakaPlayerAdapter.ts).

```typescript
// streaming/ShakaPlayerAdapter.ts
import type { SabrPlayerAdapter, SabrFormat } from 'googlevideo/sabr-streaming-adapter'
import type { RequestMetadataManager } from 'googlevideo/utils'
import { CacheManager } from 'googlevideo/utils'
import { SabrUmpProcessor } from 'googlevideo/sabr-streaming-adapter'
import shaka from 'shaka-player/dist/shaka-player.ui'

export class ShakaPlayerAdapter implements SabrPlayerAdapter {
  private player: shaka.Player
  private requestMetadataManager: RequestMetadataManager
  private cache: CacheManager

  initialize(player: shaka.Player, metadataManager: RequestMetadataManager, cache: CacheManager) {
    this.player = player
    this.requestMetadataManager = metadataManager
    this.cache = cache

    // Register custom scheme handlers at PREFERRED priority to intercept
    // all Google Video segment requests before Shaka's default HTTP plugin
    const netEngine = player.getNetworkingEngine()!
    netEngine.registerScheme('http', this.makeSchemeHandler())
    netEngine.registerScheme('https', this.makeSchemeHandler())
  }

  private makeSchemeHandler() {
    // Returns a shaka.extern.SchemePlugin that:
    // 1. Wraps each segment request in fetch() with AbortController
    // 2. Adds proxy prefix to googlevideo URLs
    // 3. For UMP responses (content-type: application/vnd.yt-ump):
    //    - Creates a SabrUmpProcessor per request
    //    - Streams response body chunk-by-chunk into processor.processChunk()
    //    - When processChunk() returns { data, done: true }, aborts stream
    //    - Returns clean media data as shaka.extern.Response
    // 4. Falls back to arrayBuffer() for browsers without ReadableStream
  }

  getPlayerTime() { return this.player.getMediaElement().currentTime }
  getPlaybackRate() { return this.player.getPlaybackRate() }
  getBandwidthEstimate() { /* from Shaka stats */ }
  getActiveTrackFormats(active: SabrFormat, all: SabrFormat[]) { /* map Shaka variant tracks → SabrFormat */ }
  registerRequestInterceptor(fn) { /* delegate to Shaka NetworkingEngine */ }
  registerResponseInterceptor(fn) { /* delegate to Shaka NetworkingEngine */ }
  dispose() { /* unregister scheme handlers and filters */ }
}
```

**Layer 2: SabrStreamingAdapter** (from googlevideo)

The orchestrator that connects the player adapter to YouTube's SABR protocol. It:
- Attaches to the player adapter via `.attach(player)`
- Registers request interceptors that build `VideoPlaybackAbrRequest` protobufs
- Registers response interceptors that handle UMP parsing, redirects, context updates
- Manages ABR state, buffered ranges, and SABR session lifecycle

**Layer 3: useYoutubePlayer composable**

```typescript
// composables/useYoutubePlayer.ts
import { SabrStreamingAdapter } from 'googlevideo/sabr-streaming-adapter'
import { ShakaPlayerAdapter } from '@/streaming/ShakaPlayerAdapter'

export function useYoutubePlayer(containerRef: Ref<HTMLElement | null>) {
  const player = shallowRef<shaka.Player | null>(null)
  const sabrAdapter = shallowRef<SabrStreamingAdapter | null>(null)
  const playerAdapter = shallowRef<ShakaPlayerAdapter | null>(null)
  const error = ref<string | null>(null)
  const state = ref<'idle' | 'loading' | 'playing' | 'paused' | 'error'>('idle')

  async function loadVideo(videoId: string) {
    shaka.polyfill.installAll()

    // 1. Create Shaka player
    if (!player.value) {
      player.value = new shaka.Player()
      await player.value.attach(containerRef.value!)
      player.value.configure({
        streaming: {
          rebufferingGoal: 15,
          bufferBehind: 30,
        },
      })
    }

    // 2. Fetch SABR streaming config from backend
    const { serverAbrUrl, ustreamerConfig, formats, poToken, clientInfo } =
      await api.get(`/youtube/streaming/${videoId}`)

    // 3. Create and wire adapters
    playerAdapter.value = new ShakaPlayerAdapter()
    sabrAdapter.value = new SabrStreamingAdapter({
      playerAdapter: playerAdapter.value,
      clientInfo,
      caching: { enabled: true },
    })

    sabrAdapter.value.setStreamingURL(serverAbrUrl)
    sabrAdapter.value.setUstreamerConfig(ustreamerConfig)
    sabrAdapter.value.setServerAbrFormats(formats)
    if (poToken) sabrAdapter.value.setPoToken(poToken)

    // 4. Attach — this registers interceptors and starts the SABR handshake
    await sabrAdapter.value.attach(player.value)

    // 5. Load a placeholder manifest to kick off Shaka
    //    (Shaka needs a manifest; SABR interceptors handle the real segment fetching)
    await player.value.load(createPlaceholderManifest(formats))
  }

  return { player, error, state, loadVideo, play, pause, seek, setVolume }
}
```

**Manifest strategy:** Shaka Player needs a manifest to initialise its streaming engine. For SABR, we generate a minimal in-memory DASH manifest from the available formats (just enough for Shaka to create its Stream object and start requesting segments). The actual segment data comes from the SABR interceptors, which bypass Shaka's normal HTTP fetching. The manifest only needs to list the available tracks with correct MIME types, codecs, and bandwidths — segment URLs can be placeholder values since they'll be intercepted.

### 5.6 Key shadcn-vue Components Used

| Component | Where | Purpose |
|---|---|---|
| `Button` | Everywhere | Primary actions |
| `Input` | SearchBar, Forms | Text input |
| `Card` | VideoCard, ChannelHeader | Content containers |
| `Dialog` | Auth modals, confirmation dialogs | Overlays |
| `DropdownMenu` | UserMenu, video actions | Context menus |
| `Sheet` | Mobile sidebar | Slide-out navigation |
| `Tabs` | SubscriptionsPage, SearchPage | Tab navigation |
| `Skeleton` | VideoCard (loading state) | Loading placeholders |
| `Avatar` | Channel avatars, user menu | Circular images |
| `Badge` | Video duration, LIVE indicator | Inline labels |
| `Command` | Search suggestions | Search autocomplete |
| `ScrollArea` | Sidebar, comment section | Scrollable containers |
| `Separator` | Layout dividers | Visual separation |
| `Tooltip` | Icon buttons | Hover labels |
| `Toast` (Sonner) | Subscribe/unsubscribe confirmations | Notifications |
| `AspectRatio` | Video thumbnails | 16:9 ratio enforcement |
| `Progress` | Video player buffer/loading | Playback progress indicator |

---

## 6. Data Flow Diagrams

### 6.1 Search Flow

```
User types in SearchBar
       │
       ▼
Vue Router → /search?q=hello+world
       │
       ▼
SearchPage.vue → useYouTube().search("hello world")
       │
       ▼
GET /api/youtube/search?q=hello+world
       │
       ▼
backend → innertube.search("hello world")
       │
       ▼
InnerTube API (proxied if browser, direct if server)
       │
       ▼
Parse response → Video[] (normalised JSON)
       │
       ▼
SearchPage renders VideoGrid → VideoCard × N
```

### 6.2 Video Playback Flow (SABR/UMP)

```
User clicks VideoCard
       │
       ▼
Vue Router → /watch?v=dQw4w9WgXcQ
       │
       ▼
WatchPage.vue → useYoutubePlayer().loadVideo("dQw4w9WgXcQ")
       │
       ├─────────────────────────────────────────────────────┐
       ▼                                                     ▼
GET /api/youtube/video/dQw4w9WgXcQ              GET /api/youtube/streaming/dQw4w9WgXcQ
  → innertube.getInfo(id)                          → extract SABR config from player response
  → return { title, channel,                       → return { serverAbrUrl, ustreamerConfig,
              description, ... }                              formats, poToken, clientInfo }
       │                                                     │
       └────────────── merged in WatchPage ◄─────────────────┘
                              │
                              ▼
              SabrStreamingAdapter.attach(shakaPlayer)
                → ShakaPlayerAdapter registers scheme handlers
                → Request/response interceptors installed
                              │
                              ▼
              Shaka loads placeholder manifest → starts requesting segments
                              │
                              ▼
              Request interceptor: builds VideoPlaybackAbrRequest protobuf
                → POSTs to SABR endpoint via proxy
                              │
                              ▼
              Response interceptor: detects application/vnd.yt-ump
                → SabrUmpProcessor.processChunk() on stream
                → Extracts MEDIA_HEADER → MEDIA → MEDIA_END
                → Returns clean media data to Shaka
                → Aborts remaining stream (bandwidth saving)
                              │
                              ▼
              Shaka decodes and renders → <video> element
```

### 6.3 Auth Flow

```
Register:
  POST /api/auth/register { email, username, password }
    → argon2id hash → insert user → generate JWT + refresh token
    → return { user, accessToken, refreshToken }

Login:
  POST /api/auth/login { email, password }
    → lookup user by email → argon2id verify → generate JWT + refresh token
    → return { user, accessToken, refreshToken }

Authenticated request:
  GET /api/subscriptions
    Header: Authorization: Bearer <accessToken>
    → middleware verifies JWT → sets userId in context

Token refresh (when access token expires):
  POST /api/auth/refresh { refreshToken }
    → lookup refresh token in DB → verify not expired
    → generate new access + refresh token pair
    → delete old refresh token
```

---

## 7. Configuration & Environment

### Backend `.env`

```bash
PORT=3001
DATABASE_PATH=./data/yutooob.db
# For Turso Cloud production, set DATABASE_URL + DATABASE_AUTH_TOKEN instead
# DATABASE_URL=libsql://your-db.turso.io
# DATABASE_AUTH_TOKEN=your-token
JWT_SECRET=change-me-to-a-random-64-char-string
JWT_ACCESS_EXPIRY=15m
JWT_REFRESH_EXPIRY=7d
CORS_ORIGIN=http://localhost:5173
```

### Frontend `.env`

```bash
VITE_API_BASE_URL=http://localhost:3001/api
VITE_PROXY_URL=http://localhost:3001/api/proxy
```

---

## 8. Development Workflow

### Initial Setup

```bash
# 1. Clone and install
git clone <repo> yutooob && cd yutooob
pnpm install

# 2. Backend
cd packages/backend
cp .env.example .env
npx drizzle-kit push             # create/update database tables
pnpm dev                       # starts on :3001

# 3. Frontend (separate terminal)
cd packages/frontend
cp .env.example .env
npx shadcn-vue@latest init     # initialise shadcn-vue
npx shadcn-vue@latest add button card input dialog dropdown-menu tabs skeleton avatar badge command scroll-area separator tooltip aspect-ratio
pnpm dev                       # starts on :5173
```

### Package Scripts

**Root `package.json`:**
```json
{
  "private": true,
  "workspaces": ["packages/*"],
  "scripts": {
    "dev": "pnpm run --recursive dev",
    "dev:backend": "pnpm run -C packages/backend dev",
    "dev:frontend": "pnpm run -C packages/frontend dev",
    "build": "pnpm run --recursive build",
    "db:push": "pnpm run -C packages/backend db:push",
    "db:studio": "pnpm run -C packages/backend db:studio"
  }
}
```

**Backend scripts:**
```json
{
  "scripts": {
    "dev": "tsx watch src/index.ts",
    "build": "tsc",
    "start": "node dist/index.js",
    "db:push": "drizzle-kit push",
    "db:studio": "drizzle-kit studio"
  }
}
```

**Frontend scripts:**
```json
{
  "scripts": {
    "dev": "vite",
    "build": "vue-tsc && vite build",
    "preview": "vite preview"
  }
}
```

---

## 9. Production Deployment

### Single-Server Setup

The frontend is built to static files and served by the backend:

```
                   ┌──────────────────────┐
  Internet ───────▶│  Backend (Hono)      │
                   │  Port 3001           │
                   │                      │
                   │  /api/*     → API    │
                   │  /*         → Static │
                   │               files  │
                   └──────────────────────┘
```

In production, the backend:
1. Serves the built frontend from `packages/frontend/dist/` at all non-API routes
2. Handles API routes normally
3. Proxies YouTube traffic

```typescript
// In production, serve frontend static files
import { serveStatic } from '@hono/node-server/serve-static'

app.use('/*', serveStatic({
  root: '../frontend/dist',
  index: 'index.html',
  // Fall through to SPA routing
  onFound: (_path, c) => c.render = undefined,
}))
app.get('/*', serveStatic({ root: '../frontend/dist', path: 'index.html' }))
```

### Reverse Proxy (optional)

For HTTPS and additional routing, put nginx or Caddy in front:

```caddyfile
yutooob.example.com {
  reverse_proxy localhost:3001
}
```

---

## 10. Implementation Phases

### Phase 1: Core Proxy + Backend Skeleton (Week 1) ✅
- [x] Monorepo setup (pnpm workspaces)
- [x] Backend: Hono server with proxy endpoint
- [x] Backend: YouTube.js session management + cache
- [x] Backend: `/api/youtube/search`, `/api/youtube/video/:id` endpoints
- [x] Frontend: Vite + Vue 3 + Tailwind + shadcn-vue scaffold
- [x] Frontend: Navbar + Sidebar layout
- [x] Frontend: HomePage with VideoGrid + VideoCard (search-driven)

### Phase 2: Video Playback (Week 1-2) ✅
- [x] Frontend: ShakaPlayerAdapter class (implementing `SabrPlayerAdapter` interface)
- [x] Frontend: SABR/UMP response handling (SabrUmpProcessor integration for `application/vnd.yt-ump`)
- [x] Frontend: SabrStreamingAdapter wiring (attach, config, interceptors)
- [x] Backend: SABR streaming config endpoint (`/api/youtube/streaming/:id`)
- [x] Frontend: Placeholder manifest generation for Shaka initialisation
- [x] Frontend: WatchPage with VideoPlayer + SABR playback
- [x] Frontend: SearchPage with results

### Phase 3: User System (Week 2)
- [ ] Backend: Database schema + migrations
- [ ] Backend: Auth endpoints (register, login, refresh, me)
- [ ] Backend: JWT middleware
- [ ] Frontend: Pinia authStore
- [ ] Frontend: LoginPage, RegisterPage
- [ ] Frontend: UserMenu in Navbar (login state)

### Phase 4: Subscriptions (Week 2-3)
- [ ] Backend: Subscription CRUD endpoints
- [ ] Backend: Subscription feed endpoint
- [ ] Frontend: Pinia subscriptionsStore
- [ ] Frontend: SubscribeButton component
- [ ] Frontend: SubscriptionsPage (feed + manage)
- [ ] Frontend: ChannelPage

### Phase 5: Polish (Week 3)
- [ ] Frontend: Dark mode toggle (VueUse useDark)
- [ ] Frontend: Loading skeletons
- [ ] Frontend: Error states + toast notifications
- [ ] Frontend: Infinite scroll on video grids
- [ ] Frontend: Responsive design (mobile sidebar as Sheet)
- [ ] Backend: Rate limiting
- [ ] Backend: Request validation (Zod schemas)
- [ ] Production build + deployment docs

---

## 11. Open Design Decisions

The following decisions have clear defaults chosen above, but are worth calling out:

| Decision | Chosen Default | Alternative | Trade-off |
|---|---|---|---|
| **ORM** | Drizzle | Prisma | Drizzle is lighter, better SQLite support; Prisma has better tooling but heavier |
| **DB** | Turso (`@tursodatabase/database`) | better-sqlite3 / PostgreSQL / libsql | Turso native driver is a drop-in SQLite replacement; local file for dev, Turso Cloud for production scale — same Drizzle ORM dialect |
| **HTTP framework** | Hono | Express / Fastify | Hono is lighter; Express has more middleware ecosystem |
| **Video streaming** | SABR via googlevideo + Shaka | Plain DASH via Shaka only | SABR is more efficient (single request per segment, server-driven ABR) but requires custom ShakaPlayerAdapter |
| **YouTube.js location** | Server-side only | Both server (metadata) + browser (via proxy) | Server-only is simpler but puts more load on backend |
| **Sub feed strategy** | Per-channel fetch | YouTube subscription RSS / OAuth | Per-channel is simpler but slower for many subscriptions |
| **Auth** | JWT + refresh tokens | Session cookies | JWT is stateless and easier with SPA; cookies are more traditional |

---

## 12. Key Risks & Mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| YouTube changes InnerTube API | App stops working | YouTube.js is actively maintained (5k+ stars, frequent releases). Pin version, monitor releases |
| IP rate limiting from YouTube | Temporary blocks | Cache aggressively, respect rate limits, rotate user agents |
| googlevideo SABR/UMP protocol changes | Playback breaks until adapter is updated | googlevideo library maintained alongside YouTube.js (same author); pin version, monitor releases |
| Shaka Player bundle size (~1.5MB) | Slow initial load | Dynamic import on WatchPage only (`import('shaka-player')`) |
| ShakaPlayerAdapter complexity | Hard to debug UMP parsing issues | Use googlevideo's reference ShakaPlayerAdapter as a starting point; add verbose logging for UMP part types |
| SABR session/PO token expiration | Mid-playback failures | SabrStreamingAdapter handles renegotiation; `onMintPoToken` callback triggers backend refresh |

---

## 13. References

- [YouTube.js](https://github.com/LuanRT/YouTube.js) — InnerTube client library (v17.2)
- [YouTube.js Browser Guide](https://ytjs.dev/guide/browser-usage.html)
- [YouTube.js Proxy Guide](https://ytjs.dev/guide/proxies.html)
- [Kira Demo](https://github.com/LuanRT/kira) — Official YouTube.js frontend demo (SABR + Shaka reference)
- [googlevideo](https://github.com/LuanRT/googlevideo) — SABR/UMP streaming library (v4.1)
- [googlevideo ShakaPlayerAdapter example](https://github.com/LuanRT/googlevideo/blob/main/examples/sabr-shaka-example/src/ShakaPlayerAdapter.ts) — Reference bridge implementation
- [shadcn-vue](https://www.shadcn-vue.com) — Vue component primitives
- [Shaka Player](https://github.com/shaka-project/shaka-player) — Media playback engine
- [Hono](https://hono.dev) — Web framework
- [Drizzle ORM](https://orm.drizzle.team) — TypeScript ORM
- [VueUse](https://vueuse.org) — Vue composition utilities
