# Yutooob

Alternative YouTube frontend — browse, search, and watch videos without the bloat.

**Status:** Phases 1–8 complete — proxy, search, video metadata with descriptions, SABR playback, comments, channel tabs (videos, shorts, playlists), playlists, sign-in delegated to **Authelia** (OIDC), channel subscriptions and OPML import/export, SponsorBlock skipping with a server-side cache, a custom player with quality, subtitle, audio and speed controls, and a settings page. Signing in is the only way to a subscription feed; anonymous visitors land on one very special video.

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

There is no home page or sidebar: opening the app takes a signed-in user to
their subscription feed, and everyone else to the Rick Astley video. That
landing page is configurable with `LANDING_URL` (an in-app path such as
`/channel/UC…` or `/search?q=…`). Search, channels, playlists and comments are
reachable from the navbar and from each other.

Browsing and playback work without auth configuration. To enable sign-in,
register an OIDC client in Authelia and copy `packages/backend/.env.example` to
`.env`, filling in `OIDC_CLIENT_ID`, `OIDC_CLIENT_SECRET` and `SESSION_SECRET`:

```yaml
identity_providers:
  oidc:
    clients:
      - client_id: yutooob
        client_secret: <generate one>
        redirect_uris:
          - http://localhost:5173/api/auth/callback
          - https://<prod-host>/api/auth/callback
        scopes: [openid, profile, email, groups]
        grant_types: [authorization_code]
        response_types: [code]
        token_endpoint_auth_method: client_secret_post
```

The redirect URI is the **frontend** origin (Vite proxies `/api`), not the
backend's port.

### Sign-in without Authelia

`packages/dev-idp` is a fixture OIDC provider for local work and for the test
suite:

```bash
pnpm dev:idp     # http://localhost:9091
```

Run the backend against it:

```bash
OIDC_ISSUER=http://localhost:9091 \
OIDC_CLIENT_ID=yutooob-dev \
OIDC_CLIENT_SECRET=dev-secret \
pnpm dev
```

Sign in as `alice` or `bob` (any password). The Playwright suite starts this
provider itself, so `pnpm test` exercises a real browser sign-in offline.

## Project Structure

```
yutooob/
├── packages/
│   ├── backend/          Hono + YouTube.js API server
│   │   ├── src/
│   │   │   ├── routes/       auth.ts, proxy.ts, youtube.ts, subscriptions.ts
│   │   │   ├── services/     youtube.ts (Innertube + channel cache), users.ts,
│   │   │   │                 subscriptions.ts, channelUploads.ts (feed cache),
│   │   │   │                 cursors.ts (pagination)
│   │   │   ├── middleware/   auth.ts (session cookie), rateLimit.ts
│   │   │   ├── db/           schema.ts, index.ts (Drizzle + libSQL)
│   │   │   └── lib/          oidc.ts, session.ts, normalize.ts
│   │   ├── drizzle/          generated SQL migrations
│   │   └── openapi.yaml      OpenAPI 3.1 specification
│   │
│   ├── dev-idp/          Fixture OIDC provider for development and tests
│   │
│   └── frontend/         Vue 3 + Vite + shadcn-vue SPA
│       └── src/
│           ├── components/   layout/ (Navbar, UserMenu), video/, channel/,
│           │                 ui/ (shadcn)
│           ├── pages/        SearchPage, WatchPage, ChannelPage, PlaylistPage,
│           │                 SubscriptionsPage
│           ├── composables/  useYouTube, useInnertube, useYoutubePlayer,
│           │                 useInfiniteScroll, usePagedList, usePlayerShortcuts,
│           │                 useTheme, useToast
│           ├── stores/       auth.ts, subscriptions.ts
│           ├── streaming/    ShakaPlayerAdapter.ts (SABR ⇄ Shaka bridge)
│           └── lib/          api.ts, utils.ts
│
├── deploy/nginx.conf     Static SPA + /api reverse proxy
├── tests/                Playwright end-to-end suite
├── DESIGN.md             Architecture & design decisions
├── AGENTS.md             Tool rules for contributors
├── Dockerfile            `backend` and `web` build targets
└── docker-compose.yml    Single-server deployment
```

## Commands

All commands run from the repo root.

| Task | Command |
|---|---|
| Install dependencies | `pnpm install` |
| Start dev servers | `pnpm dev` |
| Backend only | `pnpm dev:backend` |
| Frontend only | `pnpm dev:frontend` |
| Local identity provider | `pnpm dev:idp` |
| Type-check everything | `pnpm typecheck` |
| Lint / format | `pnpm lint` · `pnpm format` |
| Build for production | `pnpm build` |
| End-to-end tests (Playwright) | `pnpm test` |
| DB migration | `pnpm db:push` |

## Playback error reports

When playback dies with a fatal Shaka error (`Shaka Error 3004`, `1002`, a
failed segment, …) the watch page shows an overlay with a **Copy error details**
button. The copied block is one self-contained report that can go straight into
a bug report or an AI coding agent:

```
# yutooob playback report v1
## build
commit: fcb6ebd
version: 0.0.0
mode: development
## error
severity: 2 (CRITICAL)
category: 3 (MEDIA)
code: 3004 (MP4_SIDX_WRONG_BOX_TYPE)
…
```

It includes the build commit (plus `-dirty` when built from a modified tree),
mode and version; the Shaka error severity/category/code/message/`data`/stack;
the selected video and audio tracks; duration, current time, readyState,
buffered ranges and player state; SABR and PO-token setup; backoff attempts and
the last backoff error; and the last 20 player/streaming events (segment
requests, SABR status codes, format switches). Cookies, PO-token values and
signed googlevideo URL queries are redacted. The same block is logged once with
`console.error` and left on the window:

```js
copy(window.__yutooobPlaybackError); // the copy-pasteable text
window.__yutooobPlaybackReport; // the same content as structured data
```

The commit comes from `__APP_COMMIT__`, injected by
`packages/frontend/vite.config.ts`. It prefers `YUTOOOB_COMMIT` from the build
system — `nix build` passes the flake's `shortRev`/`dirtyShortRev`, and Docker
takes `--build-arg YUTOOOB_COMMIT=$(git rev-parse --short HEAD)` — then falls
back to `git rev-parse` in the checkout (`pnpm dev` / `pnpm build`), then to
`"unknown"`. It never fails the build.

## Architecture

```
Browser ──→ Frontend (Vue 3, :5173)
                │
                │  /api/*  (Vite proxy in dev, same-origin in prod)
                ▼
           Backend (Hono, :3001)
                │
                ├── /api/auth/*          Authelia OIDC (session cookie)
                ├── /api/subscriptions/* per-user channel subs + merged feed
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
| Auth | Authelia OIDC via `openid-client` 6.8 (authorization code + PKCE) |
| Database | Drizzle ORM + `@libsql/client` (SQLite file in dev, Turso in prod) |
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
| `GET` | `/api/youtube/search?q=&continuation=` | Search YouTube (paged) |
| `GET` | `/api/youtube/video/:id` | Video metadata, including the full description |
| `GET` | `/api/youtube/comments/:videoId?continuation=&sort=top\|new` | Video comments (paged) |
| `GET` | `/api/youtube/related/:videoId?continuation=` | Watch-page recommendations (paged) |
| `GET` | `/api/youtube/channel/:id` | Channel metadata |
| `GET` | `/api/youtube/channel/:id/videos?continuation=` | Channel uploads (paged) |
| `GET` | `/api/youtube/channel/:id/shorts?continuation=` | Channel shorts (paged) |
| `GET` | `/api/youtube/channel/:id/playlists?continuation=` | Channel playlists (paged) |
| `GET` | `/api/youtube/playlist/:id?continuation=` | Playlist header and videos (paged) |
| `GET` | `/api/youtube/streaming/:id` | SABR streaming config |
| `GET` | `/api/youtube/po-token/:videoId` | Proof-of-origin token for SABR playback |
| `GET` | `/api/auth/login` | Start Authelia sign-in (302) |
| `GET` | `/api/auth/callback` | OIDC redirect URI |
| `GET` | `/api/auth/me` | Current user |
| `POST` | `/api/auth/logout` | Clear the session cookie |
| `GET` | `/api/subscriptions` | Subscribed channels (401 when signed out) |
| `POST` | `/api/subscriptions` | Subscribe (`409` if already subscribed) |
| `DELETE` | `/api/subscriptions/:channelId` | Unsubscribe |
| `GET` | `/api/subscriptions/feed?continuation=` | Recent uploads from those channels (paged, served from the per-channel SQLite cache) |
| `GET` | `/api/subscriptions/opml` | Export subscriptions as an OPML document |
| `POST` | `/api/subscriptions/opml` | Import channels from an OPML document |
| `ALL` | `/api/proxy/*?__host=` | Same-origin CORS proxy for YouTube CDNs |
| `GET` | `/api/config` | Public client configuration (landing path, SponsorBlock switch) |
| `GET` | `/api/sponsorblock/:videoId` | Cached SponsorBlock segments (empty when disabled) |
| `GET` | `/api/settings` | The signed-in account's preferences (401 when signed out) |
| `PUT` | `/api/settings` | Replace the account's preferences |
| `GET` | `/api/progress/:videoId` | The signed-in account's saved playback position (401 when signed out) |
| `PUT` | `/api/progress/:videoId` | Save that position; one at either end of the video clears it |
| `GET` | `/api/health` | Health check |

Pagination cursors are opaque: search, channel, playlist and comment cursors are
single-use and answer `410` once stale (ten minutes, or any backend restart),
while the feed's offset cursor answers `400` if it cannot be decoded. A grid
holding a stale cursor restarts from its first page on its own, so it keeps
loading instead of waiting for a page reload.
API routes are rate limited per client (see `RATE_LIMIT_MAX`), and `429`
responses carry `Retry-After`.

## Settings

The settings page (`/settings`, the gear in the navbar) holds viewer
preferences:

- **SponsorBlock** — a master switch and one switch per segment category.
- **Playback defaults** — the quality ceiling, subtitle language, audio
  language and speed a video starts with. The in-player menu changes these for
  the current video only.

Settings are stored one of two ways, because the app works signed out:

| Viewer | Storage | Survives |
|---|---|---|
| Signed out | `localStorage` (`yutooob.settings.v1`) | This browser and profile |
| Signed in | `user_settings` row in SQLite, via `GET`/`PUT /api/settings` | Every device they sign in on |

The backend validates the document on write and on read: unknown categories are
rejected on save and dropped on read, so a tampered `localStorage` entry can
only ever choose a subset of the real categories. Signing in adopts the
account's document; signing out returns to the copy this browser kept. A failed
account read falls back to the browser copy rather than to nothing.

## Player

The watch page uses its own control bar instead of the browser's: native
controls cannot offer a quality menu, and their caption and speed entries
differ between browsers. Clicking the picture toggles playback; double-clicking
it toggles fullscreen.

| Control | What it does |
|---|---|
| Step back / step forward | Previous / next video in the queue the video was opened from — a playlist, or the channel's uploads when it was opened from a channel page; each button only appears when that step exists, so a video opened with no queue shows neither |
| Play / pause | Toggles playback (also by clicking the picture) |
| Time | Elapsed and total, with the seek bar above it: buffered behind, played in front, drag to scrub |
| Auto / *height* | Opens the quality list: the manifest's renditions (`2160p 4K`, `1080p FHD`, `720p HD`, …) plus **Auto** at the bottom, which hands the choice back to the adaptive ladder |
| Speed | Opens the speed list, 2.0× down to 0.25× in 0.25 steps |
| Subtitles | Opens the subtitle list: off, or any track the video carries; the word is tinted while subtitles are on |
| Volume | Opens a vertical fader (0–100%) with a mute toggle under it |
| Gear | **Mirror video**, **Loop video**, **Autoplay**, and the audio tracks |
| Theater | Last button on the right: switches between the centred watch column (playlist beside the video) and the wide layout, where the player fills the page and the playlist becomes a strip underneath |

The watch page is a centred column by default, with an active playlist in a
360 px column to the right of the video. Theater mode (the last button in the
bar) widens the player to the page and moves the playlist into a horizontal
strip below it. Hovering a row in the playlist panel or strip follows the
current video, and a chip beside Subscribe shows where you are in the list.

Once the player scrolls out of view it docks to the bottom-right corner as a
compact 360 px mini player, still playing; scrolling back returns it to the page
at full size. The same element moves, so it is never on screen twice, and the
space it came from stays reserved so the page does not jump.

Keyboard shortcuts work wherever focus is, except while typing in the search
field:

| Key | Action |
|---|---|
| `Space` | Play / pause |
| `]` | Next video in the playlist |
| `[` | Previous video in the playlist |

Hovering one of those controls shows its key in a small tooltip.

Every menu hangs directly off the button that opens it — Auto opens the quality
list, Speed the speed list, Subtitles the subtitle list, the gear the toggles
and audio tracks — centred on that button and flush with the top of the
progress line, so the playtime stays visible while a menu is open. The panels are only as wide
as their entries, and there is no second level and no back button: clicking
elsewhere, or the same button again, dismisses it. The
gear's three toggles are preferences, not per-video state: they are stored with
the rest of the settings and take effect immediately.

The queue comes from the card that was clicked. A card on a playlist page links
to `/watch?v=…&list=…`, and the watch page fetches that playlist to know what
comes before and after. A card on a channel's **Videos** tab carries that
channel's video playlist instead: YouTube mirrors `UC…` channel ids into `UULF…`
playlists, which list the channel's long-form uploads in upload order, so
opening a video from a channel starts a transient queue of that channel with the
clicked video marked — no playlist of our own to create or keep. The
all-uploads `UU…` mirror is not used: it also holds the channel's Shorts and
past live streams, which would appear as steps between ordinary videos. Search
results and the subscription feed do the same for each card's own channel, so a
click there also lands in that channel's queue; only related videos carry no
queue, and there the step buttons stay disabled.

Playback position belongs to the account. While a video plays the watch page
writes the current time to `/api/progress/:videoId` every ten seconds, and again
on pause, on switching videos and when the page goes away; opening the video
again seeks back to it and offers **Start over** in a toast. A position within
ten seconds of the beginning or the end is discarded, so a finished video starts
from 0:00. Positions live in SQLite (`watch_progress`), so they survive restarts
and follow a signed-in account to other devices; signed-out viewing has no
account to store against and always starts at the beginning.

## SponsorBlock

[SponsorBlock](https://sponsor.ajay.app) is a crowd-sourced map of YouTube
segments — sponsor reads, self-promos, intros, outros, interaction reminders.
Yutooob fetches the segments for the video you are watching and seeks past them,
with an undo for when you actually wanted to see that bit.

### Only the server talks to SponsorBlock

The browser asks Yutooob; Yutooob asks `sponsor.ajay.app`. Fetching from the
browser would be simpler — the API sends `Access-Control-Allow-Origin: *` — but
then every viewer on every device makes its own request, repeat views included,
and each viewer's IP plus the exact video they are watching goes to a third
party. The server is the only layer that can share a cache between users,
devices and restarts.

Request budget, roughly: one fetch per video per cache window. A household
watching 30 new videos a day makes about 30 requests a day — one every ~48
minutes — and re-watches, reloads and second devices cost nothing.

| Piece | Decision |
|---|---|
| Endpoint | `GET /api/sponsorblock/:videoId` → `{ segments, fetchedAt, stale }` |
| Cache | SQLite table (`sponsor_segments`), one row per video, shared by all users and kept across restarts |
| Freshness | fresh for 24 h; served stale up to 7 days while revalidating with `If-None-Match` (a `304` restarts the fresh window) |
| No segments | the `404` is cached as an empty list, so a re-watch does not ask again |
| Failures | an expired row is still served (`stale: true`) when upstream fails; a failed refresh is not retried for 5 minutes |
| Concurrency | in-flight requests for the same video are coalesced into one upstream call |
| Upstream budget | token bucket (~1 request/s, burst 3); a `429` pauses all upstream calls for 60 s and serves stale data |
| Prefetch | none — segments are fetched only for the video about to play, never for the recommendation shelf |
| Categories | one fixed set on the server (`sponsor`, `selfpromo`, `interaction`, `intro`, `outro`), filtered by the viewer's settings in the browser |

Fetches go to `sponsor.ajay.app` with a descriptive `User-Agent`, and only for
videos that are about to play. That combination is what keeps the instance far
below the API's rate limits; the cache is what keeps it there when three people
watch the same link.

`preview` and `filler` segments are deliberately not fetched: a formula preview
or a short pause is content people usually want. `poi` highlights are jump
targets without a range, so they are dropped during normalisation, as are
malformed ranges and anything shorter than half a second.

### Skipping, in the player

The browser plays the video it was already going to play; the segment list only
decides where to seek. When playback enters a segment the player jumps to its
end and shows a **Skipped *category* · Undo** toast for ten seconds. Undo seeks
back to where the skip began and opts that segment out for the rest of the
video. Nothing is skipped while paused, and the loop runs off the media
element's own progress events — no timers, no polling.

Which categories get skipped is the viewer's choice on the [settings
page](#settings). The server caches every supported category in one response,
so switching a category on or off is a client-side filter and never a refetch;
turning skipping off entirely means the player does not even ask for segments.

The server does not know who is watching: the endpoint is public, keyed by video
id only, and the response is cacheable for five minutes per browser. There are no
watched videos in the request, so the cache cannot leak a viewing history between
users.

### Configuration

| Variable | Default | Meaning |
|---|---|---|
| `SPONSORBLOCK_ENABLED` | `true` | Turn skipping off entirely; the endpoint answers with an empty list and the player skips nothing |
| `SPONSORBLOCK_API_URL` | `https://sponsor.ajay.app` | Another instance, or a stub in tests |
| `SPONSORBLOCK_TTL_HOURS` | `24` | How long a fetch counts as fresh |
| `SPONSORBLOCK_STALE_HOURS` | `168` | Absolute age after which a list is revalidated before it is served; values below the TTL are treated as the TTL |

The same switches exist as `services.yutooob.sponsorBlock.*` options in the
NixOS module.

### Attribution and licence

SponsorBlock's **API and database are licensed CC BY-NC-SA 4.0**, separately
from its GPL-3.0 code ([licence page](https://github.com/ajayyy/SponsorBlock/wiki/Database-and-API-License)).
Yutooob fetches the data at runtime rather than redistributing it, and credits
SponsorBlock on the `/about` page. The NonCommercial clause matters if an
instance is ever run as a paid service.

### Tests

The browser suite runs the endpoint against a local stub
(`tests/support/sponsorblock-stub.mjs`) whose behaviour is chosen by video-id
prefix, so it never calls the real API: one test covers a hit (normalisation and
caching), one a cached `404`, one coalescing under concurrency, and one the
`429` backoff. The skip loop is tested against an intercepted segment list on the
real player, including the undo. Cache-band and token-bucket logic are unit
tested directly.

## Deployment

`docker-compose.yml` builds two images from the same Dockerfile:

- **backend** — the Hono server, with the SQLite file on the `yutooob-data`
  volume. It applies the committed migrations on start (`RUN_MIGRATIONS=true`).
- **web** — nginx serving the built SPA and proxying `/api` to the backend.

```bash
cp docker.env.example .env    # then fill in the OIDC client and SESSION_SECRET
docker compose up --build -d
```

The app then listens on `http://localhost:8080`. Point your reverse proxy at it
for TLS, and register `<origin>/api/auth/callback` as a redirect URI on the
Authelia client.

> **Launching the backend by hand?** Pass `--max-http-header-size=65536` to
> `node` (`pnpm start`, the Docker `CMD` and the Nix wrapper already do). YouTube
> answers with roughly 17–19 KiB of response headers while Node and undici stop
> at 16 KiB, and the resulting `Headers Overflow Error` shows up as metadata
> 500s and missing PO tokens — not as a header error. The backend logs a warning
> at startup when the limit is still the default.

### NixOS

The flake exposes `packages.default` — the backend plus the built SPA — and
`nixosModules.default`, which runs the backend as a hardened systemd service.
The module does not pick a front for you: `web.enable` is **off** by default, so
the usual case — Caddy, Traefik or another reverse proxy already on the host —
needs no nginx.

```nix
{
  inputs.yutooob.url = "git+https://example.com/yutooob";

  # in your configuration:
  services.yutooob = {
    enable = true;
    publicUrl = "https://yutooob.example.com";

    # The only front is a reverse proxy on this host: keep the backend on
    # loopback, and believe the X-Forwarded-For it sets so rate limits see real
    # clients instead of one global bucket.
    bindAddress = "127.0.0.1";
    trustProxy = true;

    # Optional: where anonymous visitors land on "/" (the backend's default is
    # the Rick Astley video).
    landingUrl = "/channel/UCuAXFkgsw1L7xaCfnd5JJOw";

    oidc = {
      issuer = "https://auth.example.com";
      clientSecretFile = config.age.secrets.yutooob-oidc.path;
    };
    session.secretFile = config.age.secrets.yutooob-session.path;
  };
}
```

Secrets are handed to the service as systemd credentials, so the `yutooob` user
never needs to read the files they are declared from. Both must be **absolute**
paths — a relative one would be copied into the world-readable Nix store, so
secret-manager paths are the intended use. `dataDir` defaults to
`/var/lib/yutooob` but accepts any absolute path: under `/var/lib` systemd manages
it as a state directory, elsewhere the module creates it with tmpfiles and grants
the service write access, so the database can live on another pool without a bind
mount.

#### Caddy front

```caddyfile
yutooob.example.com {
	@api path /api/*
	handle @api {
		reverse_proxy 127.0.0.1:3001 {
			# SABR segments stream through /api/proxy. Buffering them, or a
			# short transport timeout, stalls playback mid-segment in a way that
			# looks like a frontend bug.
			flush_interval -1
			transport http {
				read_timeout 300s
				write_timeout 300s
			}
		}
	}

	handle {
		# nix build .#yutooob --print-out-paths, then append /share/yutooob/web
		root * /nix/store/…-yutooob-0.1.0/share/yutooob/web
		encode zstd gzip
		@assets path /assets/*
		header @assets Cache-Control "public, max-age=31536000, immutable"
		try_files {path} /index.html
		file_server
	}
}
```

Those `/api` settings are the Caddy spelling of the nginx vhost the module writes
(`proxy_buffering off` and 300 s read/write): without them a video plays for a few
seconds and then hangs. `encode` sits inside the static handler on purpose — the
API is either JSON (small) or video segments that are already compressed, and
wrapping it would only put the encoder in the playback path.

#### nginx front

Setting `web.enable = true` writes an nginx vhost instead — SPA from
`share/yutooob/web`, `/assets` cached immutably, `/api` unbuffered. It listens on
loopback by default, so exposing it is explicit; `bindAddress` then follows
`web.enable` and also defaults to loopback:

```nix
services.yutooob = {
  # …the settings above, minus bindAddress/trustProxy
  web = {
    enable = true;
    hostName = "yutooob.example.com";
    listenAddress = "0.0.0.0";
    enableACME = true;
    forceSSL = true;
    openFirewall = true;
  };
};
```

A development shell with Node 24, pnpm and Chromium:

```bash
nix develop
pnpm install
pnpm test
```

Either way, register `<publicUrl>/api/auth/callback` on the Authelia client.

### Checks

Every check is a Nix derivation, so one command covers the offline gate and needs
nothing installed beyond Nix itself:

```bash
nix flake check
```

That builds the package, type-checks, lints, and checks formatting (the
prettier-style `oxfmt` plus `nixfmt`). The Playwright suite is not in there: it
drives the real app against YouTube, and a sandboxed build has no network. CI
runs it as a second job, with the dependency tree and Chromium still supplied by
the flake (`nix build .#e2e-tree`, then `nix develop -c pnpm test`) — see
[`.gitlab-ci.yml`](.gitlab-ci.yml).

The dependency tree is fetched by `fetchPnpmDeps`, so changing `pnpm-lock.yaml` or
any `package.json` makes Nix report a hash mismatch. To refresh it, set
`pnpmDepsHash = lib.fakeHash;` in `flake.nix`, run `nix build .#yutooob`, and copy
the `got:` value back.

`nix flake update` moves nixpkgs; the input is the nixos.org channel tarball, so
the lock records an immutable release rather than a branch.

## Requirements

- **Node.js** ≥ 22
- **pnpm** ≥ 12 (install: `corepack enable && corepack prepare pnpm@latest --activate`)
- **Docker** (optional, for the compose deployment)
- **Nix** ≥ 2.18 with flakes (optional, for the flake and NixOS module)

## License

Dual-licensed, at your option, under the [Unlicense](UNLICENSE) (public domain)
or the [MIT License](LICENSE-MIT) — see [LICENSE](LICENSE). No copyleft and no
network clause: use it, change it, host it, ship it.

### Third-party code

The SABR player started as a port of [kira](https://github.com/LuanRT/kira), the
official YouTube.js demo frontend, which is MIT licensed (Copyright © 2025
LuanRT). Those files are marked in their headers, and kira's MIT terms are
reproduced in [NOTICE.md](NOTICE.md); keeping that notice is the one condition on
the code we took.

The large runtime dependencies are linked, not copied: [youtubei.js](https://github.com/LuanRT/YouTube.js)
and [googlevideo](https://github.com/LuanRT/GoogleVideo) (MIT — googlevideo
ships with a local patch, see [patches/README.md](patches/README.md)) and
[Shaka Player](https://github.com/shaka-project/shaka-player) (Apache-2.0).

The web app is a static bundle, so the licenses of everything compiled into it
are generated at build time and shipped with it: request `/licenses.txt` from
any Yutooob deployment (or read `packages/frontend/dist/licenses.txt` after
`pnpm build`). `nix flake check` fails if the bundle is built without it.

Invidious and Invidious Companion were read as prior art for SABR and PO-token
behaviour, but neither contributes code: the player here is a client-side
TypeScript port over `googlevideo`, not their server-side architecture. Reading
code is not copying it, so their AGPL-3.0 terms do not reach this repository.
[NOTICE.md](NOTICE.md) records the full provenance.

### Not affiliated with YouTube

YouTube is a trademark of Google LLC. Yutooob is not affiliated with, endorsed
by, or sponsored by YouTube or Google. Operating an instance is your own
responsibility: it accesses YouTube on your behalf, and YouTube's Terms of
Service apply to that use.
