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

export interface NormalizedChannel {
  id: string;
  name: string;
  handle: string | null;
  description: string | null;
  thumbnails: NormalizedThumbnail[];
  banner: NormalizedThumbnail[];
  subscriberCount: number | null;
  videoCount: number | null;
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
  const durationSec =
    typeof node.duration?.seconds === "number"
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
    publishedAt: node.published?.text
      ? null
      : node.published
        ? new Date(node.published).toISOString()
        : null,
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

// ── Text scraping helpers ─────────────────────────────────
// YouTube only renders counts, dates and durations as display text; these
// helpers turn that text back into the numbers the API promises.

const COUNT_UNITS: Record<string, number> = { K: 1_000, M: 1_000_000, B: 1_000_000_000 };

/** "1.8M views" → 1800000, "12,345 views" → 12345, "No views" → null. */
export function parseCompactCount(text: string | null | undefined): number | null {
  if (!text) return null;
  const match = String(text)
    .replace(/,/g, "")
    .match(/(\d+(?:\.\d+)?)\s*([KMB])?/i);
  if (!match) return null;
  const value = Number(match[1]);
  if (!Number.isFinite(value)) return null;
  const unit = match[2] ? COUNT_UNITS[match[2].toUpperCase()] : 1;
  return Math.round(value * (unit ?? 1));
}

/** "9:46" → 586, "1:02:03" → 3723. Returns 0 for unparseable text. */
export function parseDurationText(text: string | null | undefined): number {
  if (!text) return 0;
  const parts = String(text)
    .trim()
    .split(":")
    .map((part) => Number(part));
  if (parts.length < 2 || parts.some((part) => !Number.isFinite(part))) return 0;
  return parts.reduce((total, part) => total * 60 + part, 0);
}

const RELATIVE_UNITS: Record<string, number> = {
  second: 1_000,
  minute: 60_000,
  hour: 3_600_000,
  day: 86_400_000,
  week: 604_800_000,
  month: 2_592_000_000,
  year: 31_536_000_000,
};

/**
 * "23 hours ago" → ISO timestamp. YouTube's list surfaces only a relative age,
 * so this is an approximation of the publish time, not the real one.
 */
export function parseRelativeDate(text: string | null | undefined): string | null {
  if (!text) return null;
  const match = String(text)
    .toLowerCase()
    .match(/(\d+)\s+(second|minute|hour|day|week|month|year)s?\s+ago/);
  if (!match) return null;
  const unit = RELATIVE_UNITS[match[2]];
  if (!unit) return null;
  return new Date(Date.now() - Number(match[1]) * unit).toISOString();
}

function textOf(node: any): string | null {
  if (!node) return null;
  if (typeof node === "string") return node;
  const text = node.text?.text ?? node.text ?? node.title?.text?.text ?? node.title?.text;
  return typeof text === "string" ? text : null;
}

function metadataRowTexts(metadata: any): string[] {
  const rows = metadata?.metadata_rows ?? [];
  if (!Array.isArray(rows)) return [];
  return rows.flatMap((row: any) => {
    if (Array.isArray(row?.metadata_parts)) {
      return row.metadata_parts.map((part: any) => textOf(part?.text)).filter(Boolean);
    }
    const single = textOf(row);
    return single ? [single] : [];
  });
}

/**
 * Channels currently render a `PageHeader`; older clients and some accounts
 * still get the `C4TabbedHeader`. Read whichever showed up rather than pinning
 * to one layout.
 */
export function normalizeChannel(channel: any): NormalizedChannel {
  const meta = channel?.metadata ?? {};
  const header = channel?.header ?? {};
  const content = header?.content ?? {};

  const vanity: string | undefined = meta.vanity_channel_url;
  const handleFromVanity = vanity?.includes("/@") ? `@${vanity.split("/@")[1]}` : null;

  const rows = metadataRowTexts(content.metadata);
  const subscriberText = rows.find((row) => /subscriber/i.test(row)) ?? null;
  const videoText = rows.find((row) => /\bvideos?\b/i.test(row)) ?? null;

  return {
    id: String(meta.external_id ?? header.channel_id ?? ""),
    name: String(content.title?.text?.text ?? header.author?.name ?? meta.title ?? ""),
    handle: textOf(header.channel_handle) ?? handleFromVanity,
    description: String(content.description?.description?.text ?? meta.description ?? "") || null,
    thumbnails: normalizeThumbnails(
      content.image?.avatar?.image ?? header.author?.thumbnails ?? meta.avatar,
    ),
    banner: normalizeThumbnails(content.banner?.image ?? header.banner),
    subscriberCount: parseCompactCount(subscriberText),
    videoCount: parseCompactCount(videoText),
  };
}

/**
 * Channel listings return `LockupView` nodes, whose fields differ from the
 * `Video` nodes used by search: the id lives in `content_id`, the duration in a
 * thumbnail badge and the view count in the metadata rows.
 */
function normalizeLockup(node: any, channel: NormalizedChannelSnippet): NormalizedVideo {
  const badges: any[] = node.content_image?.overlays?.[0]?.badges ?? [];
  const durationText = badges
    .map((badge) => textOf(badge))
    .find((text) => text && /^\d+(:\d+)+$/.test(text));
  const rowTexts = metadataRowTexts(node.metadata?.metadata);
  const viewsText = rowTexts.find((text) => /view/i.test(text)) ?? null;
  const publishedText =
    rowTexts.find((text) => /ago|streamed|premier|scheduled/i.test(text)) ?? null;

  return {
    id: String(node.content_id ?? ""),
    title: String(node.metadata?.title?.text ?? ""),
    description: null,
    thumbnails: normalizeThumbnails(node.content_image?.image),
    channel,
    duration: parseDurationText(durationText),
    viewCount: parseCompactCount(viewsText),
    publishedAt: parseRelativeDate(publishedText),
    isLive:
      rowTexts.some((text) => /^live/i.test(text)) ||
      badges.some((badge) => /live/i.test(textOf(badge) ?? "")),
  };
}

/**
 * Normalise any node a feed can hand back, filling in the channel snippet when
 * the node itself does not carry one (channel listings).
 */
export function normalizeFeedVideo(node: any, channel?: NormalizedChannelSnippet): NormalizedVideo {
  if (node?.type === "LockupView") {
    return normalizeLockup(node, channel ?? normalizeChannelSnippet({}));
  }
  const video = normalizeVideo(node);
  return channel ? { ...video, channel } : video;
}
