import type { YTNodes } from "youtubei.js";

export interface NormalizedThumbnail {
  url: string;
  width: number;
  height: number;
}

export interface NormalizedChannelSnippet {
  id: string;
  name: string;
  handle: string | null;
  thumbnails: NormalizedThumbnail[];
}

export interface NormalizedVideo {
  id: string;
  title: string;
  description: string | null;
  thumbnails: NormalizedThumbnail[];
  channel: NormalizedChannelSnippet;
  duration: number; // seconds
  viewCount: number | null;
  publishedAt: string | null; // ISO 8601
  isLive: boolean;
}

export interface NormalizedVideoDetails extends NormalizedVideo {
  keywords: string[];
  category: string | null;
  allowRatings: boolean;
}

function normalizeThumbnails(thumbnails: unknown): NormalizedThumbnail[] {
  if (!Array.isArray(thumbnails)) return [];
  return thumbnails.map((t: any) => ({
    url: String(t.url || ""),
    width: Number(t.width || 0),
    height: Number(t.height || 0),
  }));
}

function normalizeChannelSnippet(node: any): NormalizedChannelSnippet {
  return {
    id: String(node.id || ""),
    name: String(node.name || node.author?.name || ""),
    handle: node.handle ? String(node.handle) : null,
    thumbnails: normalizeThumbnails(node.thumbnails || node.author?.thumbnails),
  };
}

export function normalizeVideo(node: any): NormalizedVideo {
  const durationSec = typeof node.duration?.seconds === "number"
    ? node.duration.seconds
    : typeof node.duration === "number"
      ? node.duration
      : 0;

  return {
    id: String(node.id || ""),
    title: String(node.title?.text || node.title || ""),
    description: node.description ? String(node.description) : null,
    thumbnails: normalizeThumbnails(node.thumbnails),
    channel: normalizeChannelSnippet(node),
    duration: durationSec,
    viewCount: node.view_count ? Number(node.view_count) : node.views ? Number(node.views) : null,
    publishedAt: node.published?.text ? null : node.published ? new Date(node.published).toISOString() : null,
    isLive: Boolean(node.is_live),
  };
}

export function normalizeVideoDetails(videoInfo: any): NormalizedVideoDetails {
  const basic = videoInfo.basic_info || videoInfo;
  const video: NormalizedVideo = normalizeVideo(basic);
  return {
    ...video,
    keywords: Array.isArray(basic.keywords) ? basic.keywords.map(String) : [],
    category: basic.category ? String(basic.category) : null,
    allowRatings: Boolean(basic.allow_ratings),
  };
}
