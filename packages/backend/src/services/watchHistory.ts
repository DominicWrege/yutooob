import { desc, eq } from "drizzle-orm";
import { db } from "../db/index.js";
import { watchHistory } from "../db/schema.js";
import type { NormalizedVideo } from "../lib/normalize.js";
import { videoSnapshot } from "../lib/videoSnapshot.js";

/** Videos per history page. */
export const HISTORY_PAGE_SIZE = 24;

/** A history row plus the snapshot it carries. */
export interface HistoryVideo extends NormalizedVideo {
  watchedAt: string;
}

/**
 * Add or refresh one video's history. The (user, video) primary key makes the
 * upsert the deduplication: rewatching moves the existing entry to the top
 * instead of creating a second one.
 */
export async function recordWatchHistory(userId: number, video: NormalizedVideo): Promise<void> {
  if (!video.id) return;
  const watchedAt = new Date().toISOString();
  const payload = JSON.stringify(videoSnapshot(video));

  await db
    .insert(watchHistory)
    .values({ userId, videoId: video.id, watchedAt, payload })
    .onConflictDoUpdate({
      target: [watchHistory.userId, watchHistory.videoId],
      set: { watchedAt, payload },
    });
}

/**
 * One page of a user's history, newest first. A corrupt snapshot is skipped
 * rather than taking down the whole page; the next video may still render.
 */
export async function listWatchHistory(
  userId: number,
  offset = 0,
  limit = HISTORY_PAGE_SIZE,
): Promise<{ items: HistoryVideo[]; hasMore: boolean }> {
  const rows = await db
    .select()
    .from(watchHistory)
    .where(eq(watchHistory.userId, userId))
    .orderBy(desc(watchHistory.watchedAt), desc(watchHistory.videoId))
    .limit(limit + 1)
    .offset(offset);

  const page = rows.slice(0, limit);
  const items: HistoryVideo[] = [];
  for (const row of page) {
    try {
      const video = JSON.parse(row.payload) as NormalizedVideo;
      if (!video || typeof video.id !== "string") continue;
      items.push({ ...video, watchedAt: row.watchedAt });
    } catch {
      // A corrupt snapshot should not hide the rest of the history.
    }
  }

  return { items, hasMore: rows.length > limit };
}
