import { and, eq } from "drizzle-orm";
import { db } from "../db/index.js";
import { watchProgress } from "../db/schema.js";

/** A saved position closer than this to the start is not worth resuming. */
export const MIN_RESUME_SECONDS = 5;
/** A position this close to the end means the video was finished, not paused. */
export const END_MARGIN_SECONDS = 10;

export interface StoredWatchProgress {
  positionSeconds: number;
  durationSeconds: number;
  updatedAt: string;
}

function toProgress(row: typeof watchProgress.$inferSelect): StoredWatchProgress {
  return {
    positionSeconds: row.positionSeconds,
    durationSeconds: row.durationSeconds,
    updatedAt: row.updatedAt,
  };
}

/** Where this viewer stopped in this video, if that is still worth resuming. */
export async function getWatchProgress(
  userId: number,
  videoId: string,
): Promise<StoredWatchProgress | null> {
  const [row] = await db
    .select()
    .from(watchProgress)
    .where(and(eq(watchProgress.userId, userId), eq(watchProgress.videoId, videoId)))
    .limit(1);
  return row ? toProgress(row) : null;
}

/**
 * Store the position, or drop the row when the position is not resumable:
 * watching a video to the end (or scrubbing back to the first seconds) must
 * start it from the beginning next time. Returns the stored row, or null when
 * nothing was kept.
 */
export async function saveWatchProgress(
  userId: number,
  videoId: string,
  positionSeconds: number,
  durationSeconds: number,
): Promise<StoredWatchProgress | null> {
  const position = Math.round(positionSeconds);
  const duration = Math.round(durationSeconds);
  const finished = duration > 0 && position >= duration - END_MARGIN_SECONDS;

  if (position < MIN_RESUME_SECONDS || finished) {
    await clearWatchProgress(userId, videoId);
    return null;
  }

  const updatedAt = new Date().toISOString();
  const values = {
    userId,
    videoId,
    positionSeconds: position,
    durationSeconds: duration,
    updatedAt,
  };
  await db
    .insert(watchProgress)
    .values(values)
    .onConflictDoUpdate({
      target: [watchProgress.userId, watchProgress.videoId],
      set: { positionSeconds: position, durationSeconds: duration, updatedAt },
    });

  return { positionSeconds: position, durationSeconds: duration, updatedAt };
}

export async function clearWatchProgress(userId: number, videoId: string): Promise<void> {
  await db
    .delete(watchProgress)
    .where(and(eq(watchProgress.userId, userId), eq(watchProgress.videoId, videoId)));
}
