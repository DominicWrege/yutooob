import type { NormalizedThumbnail } from "../types";

const YOUTUBE_VIDEO_STILL = /^https?:\/\/i\.ytimg\.com\/vi\/([^/]+)\//i;

/** The largest stored thumbnail, regardless of how the source ordered them. */
export function largestThumbnail(thumbnails: NormalizedThumbnail[] | undefined): string {
  let best = "";
  let bestArea = -1;
  for (const thumbnail of thumbnails ?? []) {
    if (!thumbnail.url) continue;
    const area = Math.max(0, thumbnail.width) * Math.max(0, thumbnail.height);
    if (area > bestArea) {
      best = thumbnail.url;
      bestArea = area;
    }
  }
  return best;
}

/**
 * YouTube's largest 16:9 still for a video. Playlist responses often carry
 * only small hqdefault derivatives; maxresdefault is 1280x720 when available.
 * Use `onThumbnailError` with `videoThumbnailFallback` for videos without one.
 */
export function videoThumbnail(video: { id: string; thumbnails?: NormalizedThumbnail[] }): string {
  if (!video.id) return largestThumbnail(video.thumbnails);
  return `https://i.ytimg.com/vi/${encodeURIComponent(video.id)}/maxresdefault.jpg`;
}

export function videoThumbnailFallback(video: {
  id: string;
  thumbnails?: NormalizedThumbnail[];
}): string {
  const stored = largestThumbnail(video.thumbnails);
  if (stored) return stored;
  return video.id ? `https://i.ytimg.com/vi/${encodeURIComponent(video.id)}/hqdefault.jpg` : "";
}

/** Upgrade a playlist still URL to the same video's maxres still when possible. */
export function playlistThumbnail(thumbnails: NormalizedThumbnail[] | undefined): string {
  const source = largestThumbnail(thumbnails);
  const videoId = YOUTUBE_VIDEO_STILL.exec(source)?.[1];
  return videoId ? `https://i.ytimg.com/vi/${videoId}/maxresdefault.jpg` : source;
}

/** Fall back once if the high-resolution still does not exist. */
export function onThumbnailError(event: Event, fallback: string): void {
  const image = event.currentTarget as HTMLImageElement | null;
  if (!image || !fallback || image.dataset.fallbackApplied === "true") return;
  image.dataset.fallbackApplied = "true";
  image.src = fallback;
}
