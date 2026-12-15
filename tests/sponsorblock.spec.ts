import { expect, test, type APIRequestContext } from "@playwright/test";
import { cacheState } from "../packages/backend/src/lib/sponsorBlock/cache";
import {
  parseCachedSegments,
  parseSkipSegments,
} from "../packages/backend/src/lib/sponsorBlock/payload";
import { TokenBucket } from "../packages/backend/src/lib/sponsorBlock/tokenBucket";
import {
  SKIP_LEAD_SECONDS,
  findSkipTarget,
  segmentLabel,
} from "../packages/frontend/src/lib/sponsorBlock";
import type { SponsorSegment } from "../packages/frontend/src/types";

const API = "http://localhost:3001/api";
/** The stub started by playwright.config.ts. */
const STUB = "http://127.0.0.1:9092";

const HOUR = 3_600_000;

/** A fresh video id, so the persistent test database cannot answer for it. */
function stubId(prefix: string): string {
  const random = Math.random().toString(36).slice(2);
  return `${prefix}${random}`.slice(0, 11).padEnd(11, "0");
}

async function stubStats(
  request: APIRequestContext,
): Promise<{ requests: Record<string, number>; maxActive: number }> {
  const response = await request.get(`${STUB}/__stats`);
  return (await response.json()) as { requests: Record<string, number>; maxActive: number };
}

/**
 * Keep asking until the request actually reaches the stub.
 *
 * The server's token bucket is shared by the whole file: an earlier test may
 * have spent the last token, in which case the endpoint answers "no segments"
 * without calling upstream. That is correct behaviour, so a test that needs an
 * upstream outcome waits for budget instead of assuming it.
 */
async function untilUpstreamAsked(
  request: APIRequestContext,
  videoId: string,
): Promise<Record<string, number>> {
  for (let attempt = 0; attempt < 40; attempt += 1) {
    await request.get(`${API}/sponsorblock/${videoId}`);
    const stats = await stubStats(request);
    if (stats.requests[videoId] !== undefined) return stats.requests;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`upstream was never asked about ${videoId}`);
}

function segment(overrides: Partial<SponsorSegment> = {}): SponsorSegment {
  return {
    uuid: "segment-1",
    category: "sponsor",
    start: 10,
    end: 20,
    votes: 1,
    locked: false,
    ...overrides,
  };
}

test.describe("SponsorBlock cache decisions", () => {
  test("classifies rows by age into fresh, stale and expired", () => {
    const ttl = 24 * HOUR;
    const stale = 168 * HOUR;

    expect(cacheState(0, ttl, stale)).toBe("fresh");
    expect(cacheState(23.9 * HOUR, ttl, stale)).toBe("fresh");
    expect(cacheState(24 * HOUR, ttl, stale)).toBe("stale");
    expect(cacheState(167.9 * HOUR, ttl, stale)).toBe("stale");
    expect(cacheState(168 * HOUR, ttl, stale)).toBe("expired");
    expect(cacheState(Number.POSITIVE_INFINITY, ttl, stale)).toBe("expired");
  });

  test("a stale window below the TTL cannot invert the bands", () => {
    // SPONSORBLOCK_STALE_HOURS=2 with a 24h TTL still means "expired after 24h".
    expect(cacheState(23 * HOUR, 24 * HOUR, 2 * HOUR)).toBe("fresh");
    expect(cacheState(25 * HOUR, 24 * HOUR, 2 * HOUR)).toBe("expired");
  });
});

test.describe("SponsorBlock upstream budget", () => {
  test("a token bucket bursts to its capacity, then refills by elapsed time", () => {
    let now = 0;
    const bucket = new TokenBucket(3, 1 / 1000, () => now);

    expect(bucket.tryTake()).toBe(true);
    expect(bucket.tryTake()).toBe(true);
    expect(bucket.tryTake()).toBe(true);
    expect(bucket.tryTake()).toBe(false);

    // Half a second earns half a token, which is not enough for a request.
    now += 500;
    expect(bucket.tryTake()).toBe(false);

    now += 500;
    expect(bucket.tryTake()).toBe(true);
    expect(bucket.tryTake()).toBe(false);

    // Long idle periods fill up to the burst, never beyond it.
    now += 60_000;
    expect(bucket.available()).toBe(3);
  });
});

test.describe("SponsorBlock payload normalisation", () => {
  test("keeps skippable ranges and drops everything else", () => {
    const payload = [
      {
        videoID: "abcdefghijk",
        segments: [
          { UUID: "c", segment: [30, 45], category: "outro", actionType: "skip", votes: 2 },
          { UUID: "a", segment: [10, 20.123456], category: "sponsor", votes: 3, locked: true },
          { UUID: "filler", segment: [50, 60], category: "filler" },
          { UUID: "poi", segment: [70, 80], category: "selfpromo", actionType: "poi" },
          { UUID: "thin", segment: [90, 90.2], category: "intro" },
          { UUID: "reversed", segment: [110, 100], category: "intro" },
          { UUID: "text", segment: ["100", 120], category: "intro" },
          { UUID: "nowhere" },
        ],
      },
    ];

    expect(parseSkipSegments(payload)).toEqual([
      {
        uuid: "a",
        category: "sponsor",
        start: 10,
        end: 20.123,
        votes: 3,
        locked: true,
      },
      { uuid: "c", category: "outro", start: 30, end: 45, votes: 2, locked: false },
    ]);
  });

  test("deduplicates segments by UUID and tolerates junk", () => {
    const duplicated = [
      {
        segments: [
          { UUID: "same", segment: [10, 20], category: "sponsor" },
          { UUID: "same", segment: [10, 20], category: "sponsor" },
        ],
      },
    ];

    expect(parseSkipSegments(duplicated)).toHaveLength(1);
    expect(parseSkipSegments(null)).toEqual([]);
    expect(parseSkipSegments({ segments: [] })).toEqual([]);
    expect(parseSkipSegments([{}])).toEqual([]);
    expect(parseCachedSegments("not json")).toEqual([]);
    // What is stored is the normalised list, so the round trip parses too.
    expect(parseCachedSegments(JSON.stringify(parseSkipSegments(duplicated)))).toHaveLength(1);
  });

  test("accepts the videoID endpoint's flat segment list", () => {
    // The videoID endpoint returns segments directly; the sorted hash-prefix
    // endpoint groups them under video entries. Both are valid upstream shapes.
    const payload = [
      {
        UUID: "flat",
        segment: [30, 45],
        category: "sponsor",
        actionType: "skip",
        locked: 1,
        votes: 2,
      },
    ];

    expect(parseSkipSegments(payload)).toEqual([
      {
        uuid: "flat",
        category: "sponsor",
        start: 30,
        end: 45,
        votes: 2,
        locked: true,
      },
    ]);
  });
});

test.describe("SponsorBlock skip selection", () => {
  test("returns the segment playback has entered, with a small lead", () => {
    const segments = [segment(), segment({ uuid: "second", start: 40, end: 50 })];

    expect(findSkipTarget(segments, 9, new Set())).toBeNull();
    expect(findSkipTarget(segments, 10 - SKIP_LEAD_SECONDS / 2, new Set())).toEqual(segments[0]);
    expect(findSkipTarget(segments, 12, new Set())).toEqual(segments[0]);
    expect(findSkipTarget(segments, 20, new Set())).toBeNull();
    expect(findSkipTarget(segments, 42, new Set())).toEqual(segments[1]);
  });

  test("never offers a segment the viewer undid", () => {
    const skipped = segment();
    expect(findSkipTarget([skipped], 12, new Set([skipped.uuid]))).toBeNull();
  });

  test("labels categories for the toast", () => {
    expect(segmentLabel(segment({ category: "sponsor" }))).toBe("sponsor");
    expect(segmentLabel(segment({ category: "selfpromo" }))).toBe("self-promo");
    expect(segmentLabel(segment({ category: "interaction" }))).toBe("interaction reminder");
    expect(segmentLabel(segment({ category: "something-new" }))).toBe("segment");
  });
});

test.describe("GET /api/sponsorblock/:videoId", () => {
  test("serves normalised segments and caches the fetch", async ({ request }) => {
    const videoId = stubId("hit");

    const first = await request.get(`${API}/sponsorblock/${videoId}`);
    expect(first.status()).toBe(200);
    expect(first.headers()["cache-control"]).toContain("max-age=300");

    const body = await first.json();
    expect(body.stale).toBe(false);
    expect(typeof body.fetchedAt).toBe("string");
    // The stub also sends a `filler` category, a `poi` action and a range
    // shorter than half a second; all three must be gone.
    expect(body.segments).toEqual([
      { uuid: "stub-sponsor", category: "sponsor", start: 10, end: 20, votes: 3, locked: false },
      { uuid: "stub-intro", category: "intro", start: 100, end: 130, votes: 1, locked: true },
    ]);

    // A second view is answered from SQLite: upstream is not asked again.
    const second = await request.get(`${API}/sponsorblock/${videoId}`);
    expect(await second.json()).toEqual(body);
    expect((await stubStats(request)).requests[videoId]).toBe(1);
  });

  test("caches a video that has no segments", async ({ request }) => {
    const videoId = stubId("non");

    const first = await request.get(`${API}/sponsorblock/${videoId}`);
    expect(first.status()).toBe(200);
    const body = await first.json();
    expect(body.segments).toEqual([]);
    expect(body.stale).toBe(false);
    expect(typeof body.fetchedAt).toBe("string");

    await request.get(`${API}/sponsorblock/${videoId}`);
    // The 404 is cached, so a re-watch does not ask upstream again either.
    expect((await stubStats(request)).requests[videoId]).toBe(1);
  });

  test("coalesces concurrent requests for the same video", async ({ request }) => {
    const videoId = stubId("hit");

    const [first, second] = await Promise.all([
      request.get(`${API}/sponsorblock/${videoId}`),
      request.get(`${API}/sponsorblock/${videoId}`),
    ]);

    expect(first.status()).toBe(200);
    expect(second.status()).toBe(200);
    expect((await first.json()).segments).toHaveLength(2);
    expect((await second.json()).segments).toHaveLength(2);

    const stats = await stubStats(request);
    expect(stats.requests[videoId]).toBe(1);
  });

  test("rejects ids that cannot be YouTube videos", async ({ request }) => {
    const response = await request.get(`${API}/sponsorblock/too-short`);
    expect(response.status()).toBe(400);
  });
});

test.describe("SponsorBlock rate-limit handling", () => {
  // Last in the file: a 429 from the stub pauses all upstream calls for 60s,
  // which is the behaviour under test but would hide fetches in later tests.
  test("an upstream 429 pauses further requests and returns an empty list", async ({ request }) => {
    const limited = stubId("thr");

    const requests = await untilUpstreamAsked(request, limited);
    expect(requests[limited]).toBe(1);

    // The pause means the next unknown video is answered without asking
    // upstream at all: no row, no request, no segments.
    const next = stubId("hit");
    const during = await request.get(`${API}/sponsorblock/${next}`);
    expect(during.status()).toBe(200);
    expect((await during.json()).segments).toEqual([]);
    expect((await stubStats(request)).requests[next]).toBeUndefined();
  });
});
