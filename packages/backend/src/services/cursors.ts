interface CursorEntry {
  expiresAt: number;
  feed: { has_continuation: boolean; getContinuation(): Promise<unknown> };
}

const CURSOR_TTL_MS = 10 * 60 * 1000;
const CURSOR_LIMIT = 500;

/**
 * Pagination cursors are opaque ids for feed objects held in memory: the
 * library exposes `getContinuation()` on a live feed, not a resumable token we
 * could hand to the browser. Cursors are single-use and expire, and a restart
 * simply invalidates them — the client restarts the search.
 */
const cursors = new Map<string, CursorEntry>();

function prune(now: number): void {
  for (const [id, entry] of cursors) {
    if (entry.expiresAt <= now) cursors.delete(id);
  }
}

/** Store the feed and return its cursor, or null when there is nothing more. */
export function saveCursor(feed: unknown): string | null {
  const candidate = feed as CursorEntry["feed"] | null | undefined;
  if (!candidate?.has_continuation) return null;

  const now = Date.now();
  prune(now);

  if (cursors.size >= CURSOR_LIMIT) {
    const oldest = cursors.keys().next().value;
    if (oldest !== undefined) cursors.delete(oldest);
  }

  const id = crypto.randomUUID();
  cursors.set(id, { expiresAt: now + CURSOR_TTL_MS, feed: candidate });
  return id;
}

/** Consume a cursor and return the next page, or null when it is unknown. */
export async function continueFeed(id: string): Promise<unknown | null> {
  const entry = cursors.get(id);
  if (!entry) return null;

  cursors.delete(id);
  if (entry.expiresAt <= Date.now()) return null;

  return entry.feed.getContinuation();
}
