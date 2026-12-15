import { desc, sql } from "drizzle-orm";
import { db } from "../db/index.js";
import { videoViews } from "../db/schema.js";
import type { NormalizedVideo } from "../lib/normalize.js";

/** How many videos the instance overview shows. */
export const POPULAR_LIMIT = 24;

export interface PopularVideo extends NormalizedVideo {
  instanceViews: number;
}

function snapshot(video: NormalizedVideo): NormalizedVideo {
  return {
    id: video.id,
    title: video.title,
    description: video.description,
    thumbnails: video.thumbnails,
    channel: video.channel,
    duration: video.duration,
    viewCount: video.viewCount,
    publishedAt: video.publishedAt,
    isLive: video.isLive,
  };
}

/** Count one successful watch-page metadata load. */
export async function recordVideoView(video: NormalizedVideo): Promise<void> {
  if (!video.id) return;
  const now = new Date().toISOString();
  const payload = JSON.stringify(snapshot(video));

  await db
    .insert(videoViews)
    .values({ videoId: video.id, views: 1, lastViewedAt: now, payload })
    .onConflictDoUpdate({
      target: videoViews.videoId,
      set: {
        views: sql`${videoViews.views} + 1`,
        lastViewedAt: now,
        payload,
      },
    });
}

/** Most-viewed videos on this instance, newest among ties. */
export async function listPopularVideos(limit = POPULAR_LIMIT): Promise<PopularVideo[]> {
  const rows = await db
    .select()
    .from(videoViews)
    .orderBy(desc(videoViews.views), desc(videoViews.lastViewedAt))
    .limit(limit);

  const items: PopularVideo[] = [];
  for (const row of rows) {
    try {
      const video = JSON.parse(row.payload) as NormalizedVideo;
      if (!video || typeof video.id !== "string") continue;
      items.push({ ...video, instanceViews: row.views });
    } catch {
      // A corrupt snapshot should not take down the whole overview.
    }
  }
  return items;
}
