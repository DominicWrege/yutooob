interface ContinuableFeed {
  has_continuation: boolean;
  getContinuation(): Promise<unknown>;
}

interface CursorEntry {
  expiresAt: number;
  feed: ContinuableFeed;
  /** Opaque payload handed back with the next page (e.g. the channel snippet). */
  data: unknown;
}

const CURSOR_TTL_MS = 10 * 60 * 1000;
const CURSOR_LIMIT = 100;

/**
 * Pagination cursors are opaque ids for feed objects held in memory: the
 * library exposes `getContinuation()` on a live feed, not a resumable token we
 * could hand to the browser. Cursors are single-use and expire, and a restart
 * simply invalidates them — the client restarts the listing.
 *
 * Because a cursor pins its feed, the limit also bounds memory. A cursor lives
 * only until its page is read or ten minutes pass, so one active scroller keeps
 * one cursor at a time.
 */
const cursors = new Map<string, CursorEntry>();

function prune(now: number): void {
  for (const [id, entry] of cursors) {
    if (entry.expiresAt <= now) cursors.delete(id);
  }
}

/** Store the feed and return its cursor, or null when there is nothing more. */
export function saveCursor(feed: unknown, data?: unknown): string | null {
  const candidate = feed as ContinuableFeed | null | undefined;
  if (!candidate?.has_continuation) return null;

  const now = Date.now();
  prune(now);

  if (cursors.size >= CURSOR_LIMIT) {
    const oldest = cursors.keys().next().value;
    if (oldest !== undefined) cursors.delete(oldest);
  }

  const id = crypto.randomUUID();
  cursors.set(id, { expiresAt: now + CURSOR_TTL_MS, feed: candidate, data });
  return id;
}

/** Consume a cursor and return its next page, or null when it is unknown. */
export async function continueFeed(id: string): Promise<{ feed: unknown; data: unknown } | null> {
  const entry = cursors.get(id);
  if (!entry) return null;

  cursors.delete(id);
  if (entry.expiresAt <= Date.now()) return null;

  return { feed: await entry.feed.getContinuation(), data: entry.data };
}
