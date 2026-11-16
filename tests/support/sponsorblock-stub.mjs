/**
 * A stand-in SponsorBlock API for the browser suite.
 *
 * The real service is crowd-run and rate-limited; tests must never depend on it
 * or add load to it. Video ids pick the behaviour, so every test can mint a
 * fresh uncached id and still choose the answer:
 *
 *   hit…  → 200 with segments (one `ETag`, 304 when `If-None-Match` matches)
 *   thr…  → 429, the rate-limit response
 *   else  → 404, "this video has no segments"
 *
 * `GET /__stats` reports per-video request counts and peak concurrency, which
 * is how the cache and single-flight tests see what actually reached upstream.
 */
import { createServer } from "node:http";

const PORT = Number(process.env.SPONSORBLOCK_STUB_PORT ?? 9092);
/** Widen the window a coalescing test can observe. */
const DELAY_MS = 120;
const ETAG = '"stub-segments-v1"';

/** Build counts, so a second request for the same video is visible. */
const requests = new Map();
let active = 0;
let maxActive = 0;

const SEGMENTS = [
  {
    UUID: "stub-sponsor",
    segment: [10, 20],
    category: "sponsor",
    actionType: "skip",
    locked: false,
    votes: 3,
    videoDuration: 300,
  },
  {
    UUID: "stub-intro",
    segment: [100, 130],
    category: "intro",
    actionType: "skip",
    locked: true,
    votes: 1,
    videoDuration: 300,
  },
  // Filtered by the server: a category outside the skip set, a `poi` highlight
  // (a jump target, not a range), and a range too short to be worth a seek.
  {
    UUID: "stub-filler",
    segment: [140, 150],
    category: "filler",
    actionType: "skip",
    locked: false,
    votes: 0,
    videoDuration: 300,
  },
  {
    UUID: "stub-poi",
    segment: [160, 170],
    category: "selfpromo",
    actionType: "poi",
    locked: false,
    votes: 0,
    videoDuration: 300,
  },
  {
    UUID: "stub-thin",
    segment: [180, 180.2],
    category: "outro",
    actionType: "skip",
    locked: false,
    votes: 0,
    videoDuration: 300,
  },
];

function send(res, status, body, headers = {}) {
  const payload = body === null ? "" : JSON.stringify(body);
  res.writeHead(status, {
    "content-type": "application/json",
    "content-length": Buffer.byteLength(payload),
    ...headers,
  });
  res.end(payload);
}

const server = createServer((req, res) => {
  const url = new URL(req.url ?? "/", "http://localhost");

  if (url.pathname === "/__stats") {
    send(res, 200, { requests: Object.fromEntries(requests), maxActive });
    return;
  }

  if (url.pathname !== "/api/skipSegments") {
    send(res, 404, { error: "not found" });
    return;
  }

  const videoId = url.searchParams.get("videoID") ?? "";
  requests.set(videoId, (requests.get(videoId) ?? 0) + 1);
  active += 1;
  maxActive = Math.max(maxActive, active);

  setTimeout(() => {
    active -= 1;

    if (videoId.startsWith("thr")) {
      send(res, 429, { error: "rate limited" });
      return;
    }

    if (videoId.startsWith("hit")) {
      if (req.headers["if-none-match"] === ETAG) {
        res.writeHead(304, { etag: ETAG });
        res.end();
        return;
      }
      send(res, 200, [{ videoID: videoId, hash: "stub-hash", segments: SEGMENTS }], {
        etag: ETAG,
      });
      return;
    }

    send(res, 404, { error: "No segments found" });
  }, DELAY_MS);
});

server.listen(PORT, "127.0.0.1", () => {
  console.log(`[sponsorblock-stub] listening on http://127.0.0.1:${PORT}`);
});
