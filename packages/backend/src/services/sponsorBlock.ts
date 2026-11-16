import { eq } from "drizzle-orm";
import { config } from "../config.js";
import { db } from "../db/index.js";
import { sponsorSegments, type SponsorSegmentsRow } from "../db/schema.js";
import { logger } from "../lib/logger.js";
import { cacheState } from "../lib/sponsorBlock/cache.js";
import { parseCachedSegments, type SponsorSegment } from "../lib/sponsorBlock/payload.js";
import { TokenBucket } from "../lib/sponsorBlock/tokenBucket.js";
import { fetchSkipSegments } from "../lib/sponsorBlock/upstream.js";

export interface SponsorSegmentsView {
  segments: SponsorSegment[];
  /** When upstream last confirmed this row; null when it was never reached. */
  fetchedAt: string | null;
  /** The copy is past its TTL and may lag behind the crowd's votes. */
  stale: boolean;
}

/**
 * Identifies Yutooob to the SponsorBlock API. Instances are asked to send a
 * descriptive agent and to stay within the published rate limits; the cache and
 * the token bucket are how this one does that.
 */
const USER_AGENT = "yutooob/0.1.0 (+https://lab.home.5kw.li/foldu/yutooob)";

const UPSTREAM_TIMEOUT_MS = 5_000;
/** A `429` means the instance is over budget: stop asking for a while. */
const RATE_LIMIT_PAUSE_MS = 60_000;
/** Do not retry a failed refresh on every view of the same video. */
const REFRESH_FAILURE_BACKOFF_MS = 5 * 60_000;

/** ~1 request/second with a burst of 3, well inside the API's published limits. */
const bucket = new TokenBucket(3, 1 / 1000);
/** Requests already in flight, so a crowd of viewers costs one upstream call. */
const inFlight = new Map<string, Promise<SponsorSegmentsView | null>>();
/** Videos whose last refresh failed, with the time of that failure. */
const failedRefreshAt = new Map<string, number>();
/** Set after a `429`; no upstream call is made before it passes. */
let pausedUntil = 0;

/** Config in milliseconds, with the stale window never shorter than the TTL. */
function windows(): { ttlMs: number; staleMs: number } {
  const ttlMs = config.sponsorBlock.ttlHours * 3_600_000;
  const staleMs = Math.max(config.sponsorBlock.staleHours * 3_600_000, ttlMs);
  return { ttlMs, staleMs };
}

function emptyView(): SponsorSegmentsView {
  return { segments: [], fetchedAt: null, stale: false };
}

function toView(row: SponsorSegmentsRow, stale: boolean): SponsorSegmentsView {
  return {
    segments: parseCachedSegments(row.segments),
    fetchedAt: row.fetchedAt,
    stale,
  };
}

function ageOf(row: SponsorSegmentsRow, now: number): number {
  const fetchedAt = Date.parse(row.fetchedAt);
  return Number.isNaN(fetchedAt) ? Number.POSITIVE_INFINITY : now - fetchedAt;
}

function backedOff(videoId: string, now: number): boolean {
  const failedAt = failedRefreshAt.get(videoId);
  return failedAt !== undefined && now - failedAt < REFRESH_FAILURE_BACKOFF_MS;
}

async function readRow(videoId: string): Promise<SponsorSegmentsRow | null> {
  const [row] = await db
    .select()
    .from(sponsorSegments)
    .where(eq(sponsorSegments.videoId, videoId))
    .limit(1);
  return row ?? null;
}

/** Store a confirmed answer, replacing any previous copy. */
async function writeRow(
  videoId: string,
  segments: SponsorSegment[],
  etag: string | null,
  fetchedAt: string,
): Promise<void> {
  await db
    .insert(sponsorSegments)
    .values({ videoId, segments: JSON.stringify(segments), etag, fetchedAt })
    .onConflictDoUpdate({
      target: sponsorSegments.videoId,
      set: { segments: JSON.stringify(segments), etag, fetchedAt },
    });
}

/** A `304` confirms the cached data: restart the fresh window, keep the body. */
async function touchRow(videoId: string, fetchedAt: string): Promise<void> {
  await db.update(sponsorSegments).set({ fetchedAt }).where(eq(sponsorSegments.videoId, videoId));
}

/**
 * Ask upstream once, under the token bucket, and store what came back. Returns
 * null when nothing usable was learned, so callers can fall back to the cache.
 */
async function performRefresh(
  videoId: string,
  row: SponsorSegmentsRow | null,
): Promise<SponsorSegmentsView | null> {
  if (Date.now() < pausedUntil) return null;

  if (!bucket.tryTake()) {
    logger.debug({ videoId }, "sponsorblock: upstream budget spent");
    return null;
  }

  const startedAt = Date.now();
  const result = await fetchSkipSegments({
    apiUrl: config.sponsorBlock.apiUrl,
    videoId,
    etag: row?.etag ?? null,
    userAgent: USER_AGENT,
    timeoutMs: UPSTREAM_TIMEOUT_MS,
  });

  switch (result.status) {
    case "found": {
      const fetchedAt = new Date().toISOString();
      await writeRow(videoId, result.segments, result.etag, fetchedAt);
      logger.info(
        { videoId, segments: result.segments.length, ms: Date.now() - startedAt },
        "sponsorblock: fetched segments",
      );
      return { segments: result.segments, fetchedAt, stale: false };
    }

    case "unchanged": {
      if (!row) return null;
      const fetchedAt = new Date().toISOString();
      await touchRow(videoId, fetchedAt);
      logger.debug({ videoId, ms: Date.now() - startedAt }, "sponsorblock: cache still valid");
      return { segments: parseCachedSegments(row.segments), fetchedAt, stale: false };
    }

    case "missing": {
      const fetchedAt = new Date().toISOString();
      // Cache the absence as an empty list: a re-watch must not ask again.
      await writeRow(videoId, [], null, fetchedAt);
      logger.info({ videoId, ms: Date.now() - startedAt }, "sponsorblock: no segments");
      return { segments: [], fetchedAt, stale: false };
    }

    case "rate-limited": {
      pausedUntil = Date.now() + RATE_LIMIT_PAUSE_MS;
      logger.warn(
        { videoId, pauseMs: RATE_LIMIT_PAUSE_MS },
        "sponsorblock: upstream rate limited; pausing requests",
      );
      return null;
    }

    case "error": {
      failedRefreshAt.set(videoId, Date.now());
      logger.warn(
        { videoId, error: result.message, ms: Date.now() - startedAt },
        "sponsorblock: upstream request failed",
      );
      return null;
    }
  }
}

/** Coalesce concurrent refreshes of one video into a single upstream call. */
function refresh(
  videoId: string,
  row: SponsorSegmentsRow | null,
): Promise<SponsorSegmentsView | null> {
  const pending = inFlight.get(videoId);
  if (pending) return pending;

  const promise = performRefresh(videoId, row).finally(() => inFlight.delete(videoId));
  inFlight.set(videoId, promise);
  return promise;
}

/**
 * Segments for one video, from the cache where possible.
 *
 * - fresh: answered from SQLite, upstream untouched.
 * - stale: answered from SQLite now, revalidated in the background (a `304`
 *   makes it fresh again).
 * - expired or unknown: revalidated before answering. If that fails, an expired
 *   row is still served with `stale: true`; an unknown video simply has none.
 */
export async function getSponsorSegments(videoId: string): Promise<SponsorSegmentsView> {
  const row = await readRow(videoId);
  const now = Date.now();

  if (!row) {
    const refreshed = await refresh(videoId, null);
    return refreshed ?? emptyView();
  }

  const { ttlMs, staleMs } = windows();
  const state = cacheState(ageOf(row, now), ttlMs, staleMs);

  if (state === "fresh") return toView(row, false);

  if (state === "stale") {
    if (now >= pausedUntil && !backedOff(videoId, now)) {
      void refresh(videoId, row).catch(() => {
        // Background revalidation never fails the request it was started for.
      });
    }
    return toView(row, true);
  }

  const refreshed = await refresh(videoId, row);
  return refreshed ?? toView(row, true);
}
