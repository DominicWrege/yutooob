import type { NormalizedVideo } from "./normalize.js";

/**
 * The video fields a card needs, detached from the watch-page-only details
 * (chapters, keywords) before it is stored in a cache or history row.
 */
export function videoSnapshot(video: NormalizedVideo): NormalizedVideo {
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
