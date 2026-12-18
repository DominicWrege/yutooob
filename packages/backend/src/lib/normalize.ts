import { decodeHtmlEntities } from "./htmlEntities.js";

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
  chapters: NormalizedVideoChapter[];
}

/** A creator or auto-generated chapter, positioned in seconds from the start. */
export interface NormalizedVideoChapter {
  title: string;
  start: number;
  end: number;
  /** The largest still YouTube supplies for the chapter, when it has one. */
  thumbnail: NormalizedThumbnail | null;
}

export interface NormalizedCommentAuthor {
  /** Channel id, when YouTube exposes one (it omits it for hidden accounts). */
  id: string | null;
  name: string;
  handle: string | null;
  thumbnails: NormalizedThumbnail[];
  isChannelOwner: boolean;
  isMember: boolean;
}

export interface NormalizedComment {
  id: string;
  author: NormalizedCommentAuthor;
  content: string;
  likeCount: number | null;
  replyCount: number | null;
  publishedAt: string | null; // ISO 8601, approximated from relative text
  isPinned: boolean;
  isHearted: boolean;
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
  /** Which tabs the channel actually has, so the SPA can hide empty ones. */
  hasShorts: boolean;
  hasPlaylists: boolean;
}

export interface NormalizedShort {
  /** The short is a regular video, so this is playable via the watch page. */
  id: string;
  title: string;
  thumbnails: NormalizedThumbnail[];
  viewCount: number | null;
}

export interface NormalizedPlaylist {
  id: string;
  title: string;
  thumbnails: NormalizedThumbnail[];
  videoCount: number | null;
  channel: NormalizedChannelSnippet;
}

export interface NormalizedPlaylistDetails {
  id: string;
  title: string;
  description: string | null;
  channel: NormalizedChannelSnippet;
  thumbnails: NormalizedThumbnail[];
  videoCount: number | null;
  viewCount: number | null;
  /** ISO 8601 when YouTube's "Last updated on …" text parses, else null. */
  lastUpdated: string | null;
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
  // A feed node's own `id` is the *video* id; the channel lives on `author`
  // (search results, video renderers) or `channel` (player responses). Reading
  // `node.id` here made every search result link to `/channel/<videoId>`.
  const author = node?.author && typeof node.author === "object" ? node.author : undefined;
  const channel = node?.channel && typeof node.channel === "object" ? node.channel : undefined;
  const channelNode = author ?? channel ?? {};

  return {
    id: String(channelNode.id ?? node?.channel_id ?? node?.id ?? ""),
    name: decodeHtmlEntities(String(node?.name ?? channelNode.name ?? "")),
    handle: channelNode.handle
      ? decodeHtmlEntities(String(channelNode.handle))
      : node?.handle
        ? decodeHtmlEntities(String(node.handle))
        : null,
    thumbnails: normalizeThumbnails(channelNode.thumbnails ?? node?.thumbnails),
  };
}

export function normalizeVideo(node: any): NormalizedVideo {
  const durationSec =
    typeof node.duration?.seconds === "number"
      ? node.duration.seconds
      : typeof node.duration === "number"
        ? node.duration
        : 0;
  // Feed renderers call the list `thumbnails`; the player's `VideoDetails`
  // calls it `thumbnail`. Without the second name watch-page metadata (and
  // every snapshot built from it, like popular and history) lost its images.
  const thumbnails = normalizeThumbnails(node.thumbnails);

  return {
    id: String(node.id || ""),
    title: decodeHtmlEntities(String(node.title?.text || node.title || "")),
    description: node.description ? decodeHtmlEntities(String(node.description)) : null,
    thumbnails: thumbnails.length > 0 ? thumbnails : normalizeThumbnails(node.thumbnail),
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

/** Profiles link as `/@handle`; the handle itself only exists in that URL. */
function handleFromProfileUrl(url: unknown): string | null {
  if (typeof url !== "string") return null;
  const match = url.match(/\/@([\w.-]+)/);
  return match ? `@${match[1]}` : null;
}

/**
 * The player response only carries a truncated `short_description`; the full
 * text lives in the watch page's secondary info, which YouTube.js exposes as a
 * `Text` (runs joined, newlines included). Layouts without that block fall back
 * to the truncated copy rather than dropping the description.
 */
function fullDescription(videoInfo: any): string | null {
  const expanded = videoInfo?.secondary_info?.description?.toString?.();
  if (typeof expanded === "string" && expanded.trim()) return decodeHtmlEntities(expanded);

  const short = videoInfo?.basic_info?.short_description;
  return typeof short === "string" && short.trim() ? decodeHtmlEntities(short) : null;
}

/**
 * The player response carries `publish_date` (an ISO timestamp), which feed
 * nodes do not, so `normalizeVideo` cannot find a publish time here.
 */
function fullPublishDate(videoInfo: any): string | null {
  const raw = videoInfo?.basic_info?.publish_date ?? videoInfo?.basic_info?.upload_date;
  if (typeof raw !== "string") return null;
  const date = new Date(raw);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

/**
 * Chapters travel with the watch page's player overlays as marker groups. The
 * chapter group is the one carrying `chapters` on its value; preferring the
 * `DESCRIPTION_CHAPTERS` key keeps the heatmap, quiz and annotation markers
 * out of the list. YouTube sends each start but not an end, so the next start
 * (or the duration for the last chapter) closes the range.
 */
function normalizeChapters(videoInfo: any, duration: number): NormalizedVideoChapter[] {
  const markers = videoInfo?.player_overlays?.decorated_player_bar?.player_bar?.markers_map;
  if (!Array.isArray(markers)) return [];

  const chapterMarker =
    markers.find(
      (marker: any) =>
        marker?.marker_key === "DESCRIPTION_CHAPTERS" && Array.isArray(marker?.value?.chapters),
    ) ?? markers.find((marker: any) => Array.isArray(marker?.value?.chapters));
  const rawChapters = chapterMarker?.value?.chapters;
  if (!Array.isArray(rawChapters)) return [];

  const chapters: Array<Omit<NormalizedVideoChapter, "end">> = [];
  for (const chapter of rawChapters) {
    const rawStart =
      chapter?.time_range_start_millis ?? chapter?.timeRangeStartMillis ?? chapter?.start;
    const start = Number(rawStart) / 1000;
    if (!Number.isFinite(start) || start < 0) continue;

    const title = decodeHtmlEntities(
      String(chapter?.title?.toString?.() ?? chapter?.title ?? ""),
    ).trim();
    const thumbnails = normalizeThumbnails(chapter?.thumbnail).filter((thumbnail) => thumbnail.url);
    const thumbnail = thumbnails.reduce<NormalizedThumbnail | null>(
      (largest, candidate) =>
        !largest || candidate.width * candidate.height > largest.width * largest.height
          ? candidate
          : largest,
      null,
    );

    chapters.push({ title, start, thumbnail });
  }
  chapters.sort((a, b) => a.start - b.start);

  // Two chapters at the same start would make one zero-length range.
  const distinct = chapters.filter(
    (chapter, index) => index === 0 || chapter.start > chapters[index - 1].start,
  );

  return distinct.map((chapter, index) => ({
    title: chapter.title || `Chapter ${index + 1}`,
    start: chapter.start,
    end:
      index + 1 < distinct.length ? distinct[index + 1].start : Math.max(chapter.start, duration),
    thumbnail: chapter.thumbnail,
  }));
}

export function normalizeVideoDetails(videoInfo: any): NormalizedVideoDetails {
  const basic = videoInfo.basic_info || videoInfo;
  const video: NormalizedVideo = normalizeVideo(basic);

  // `basic_info` is shaped like a player response, not a feed node: the channel
  // lives in its own `channel` object, so `normalizeVideo` would have read the
  // *video* id as the channel id. The watch page's owner block has the name,
  // handle and avatar; prefer it and fall back to the player response.
  const author = videoInfo?.secondary_info?.owner?.author;
  const channel: NormalizedChannelSnippet = {
    id: String(author?.id ?? basic.channel?.id ?? basic.channel_id ?? ""),
    name: decodeHtmlEntities(
      String(videoInfo?.secondary_info?.owner?.title?.toString?.() ?? basic.channel?.name ?? ""),
    ),
    handle: handleFromProfileUrl(author?.url),
    thumbnails: normalizeThumbnails(author?.thumbnails ?? basic.channel?.thumbnails),
  };

  return {
    ...video,
    channel,
    description: fullDescription(videoInfo),
    publishedAt: fullPublishDate(videoInfo) ?? video.publishedAt,
    keywords: Array.isArray(basic.keywords)
      ? basic.keywords.map((keyword: unknown) => decodeHtmlEntities(String(keyword)))
      : [],
    category: basic.category ? decodeHtmlEntities(String(basic.category)) : null,
    allowRatings: Boolean(basic.allow_ratings),
    chapters: normalizeChapters(videoInfo, video.duration),
  };
}

// ── Text scraping helpers ─────────────────────────────────
// YouTube only renders counts, dates and durations as display text; these
// helpers turn that text back into the numbers the API promises.

const COUNT_UNITS: Record<string, number> = {
  K: 1_000,
  THOUSAND: 1_000,
  M: 1_000_000,
  MILLION: 1_000_000,
  B: 1_000_000_000,
  BILLION: 1_000_000_000,
};

/** "1.8M views" or "1.8 million views" → 1800000, "12,345 views" → 12345. */
export function parseCompactCount(text: string | null | undefined): number | null {
  if (!text) return null;
  const match = String(text)
    .replace(/,/g, "")
    .match(/(\d+(?:\.\d+)?)\s*([KMB]|thousand|million|billion)?/i);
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
  s: 1_000,
  sec: 1_000,
  second: 1_000,
  m: 60_000,
  min: 60_000,
  minute: 60_000,
  h: 3_600_000,
  hr: 3_600_000,
  hour: 3_600_000,
  d: 86_400_000,
  day: 86_400_000,
  w: 604_800_000,
  week: 604_800_000,
  mo: 2_592_000_000,
  month: 2_592_000_000,
  y: 31_536_000_000,
  yr: 31_536_000_000,
  year: 31_536_000_000,
};

/**
 * "23 hours ago" → ISO timestamp. YouTube's list surfaces only a relative age,
 * so this is an approximation of the publish time, not the real one.
 *
 * Lists spell ages out ("23 hours ago") while watch-page recommendation
 * lockups abbreviate them ("23h ago", "11mo ago"); both are accepted. A bare
 * "m" means minutes — months are "mo".
 */
export function parseRelativeDate(text: string | null | undefined): string | null {
  if (!text) return null;
  const match = String(text)
    .toLowerCase()
    .match(
      /(\d+)\s*(seconds?|secs?|s|minutes?|mins?|m|hours?|hrs?|h|days?|d|weeks?|w|months?|mos?|mo|years?|yrs?|y)\s+ago/,
    );
  if (!match) return null;
  const unit = RELATIVE_UNITS[match[2].replace(/s$/, "")] ?? RELATIVE_UNITS[match[2]];
  if (!unit) return null;
  return new Date(Date.now() - Number(match[1]) * unit).toISOString();
}

function textOf(node: any): string | null {
  if (!node) return null;
  if (typeof node === "string") return decodeHtmlEntities(node);
  const text = node.text?.text ?? node.text ?? node.title?.text?.text ?? node.title?.text;
  return typeof text === "string" ? decodeHtmlEntities(text) : null;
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
    name: decodeHtmlEntities(
      String(content.title?.text?.text ?? header.author?.name ?? meta.title ?? ""),
    ),
    handle: textOf(header.channel_handle) ?? handleFromVanity,
    description:
      decodeHtmlEntities(
        String(content.description?.description?.text ?? meta.description ?? ""),
      ) || null,
    thumbnails: normalizeThumbnails(
      content.image?.avatar?.image ?? header.author?.thumbnails ?? meta.avatar,
    ),
    banner: normalizeThumbnails(content.banner?.image ?? header.banner),
    subscriberCount: parseCompactCount(subscriberText),
    videoCount: parseCompactCount(videoText),
    hasShorts: Boolean(channel?.has_shorts),
    hasPlaylists: Boolean(channel?.has_playlists),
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
    title: decodeHtmlEntities(String(node.metadata?.title?.text ?? "")),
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
 * A playlist that also holds Shorts lists them as `ShortsLockupView`s: the id
 * sits on the tap endpoint, the title and view count in the overlay, and the
 * picture is the portrait frame. None of the video-shaped fields `normalizeVideo`
 * reads exist, so without this a Short in a playlist came out with no id, no
 * title, no picture and no view count.
 */
function normalizeShortsLockup(node: any, channel: NormalizedChannelSnippet): NormalizedVideo {
  const short = normalizeShort(node);
  return {
    id: short.id,
    title: short.title,
    description: null,
    thumbnails: short.thumbnails,
    channel,
    // Shorts carry no length in the playlist row; the card hides the badge.
    duration: 0,
    viewCount: short.viewCount,
    publishedAt: null,
    isLive: false,
  };
}

const MEMBERS_ONLY_STYLE = "BADGE_STYLE_TYPE_MEMBERS_ONLY";

function isMembersOnlyBadge(badge: any): boolean {
  if (badge?.style === MEMBERS_ONLY_STYLE) return true;
  const text = badge?.label ?? badge?.text ?? textOf(badge);
  return typeof text === "string" && /members[ -]only/i.test(text);
}

/**
 * Members-only uploads can't be played without a membership. Classic `Video`
 * renderers flag them in `badges`; `LockupView`s in a metadata row badge.
 */
export function isMembersOnly(node: any): boolean {
  if ((node?.badges ?? []).some(isMembersOnlyBadge)) return true;
  const rows: any[] = node?.metadata?.metadata?.metadata_rows ?? [];
  return rows.some((row) => (row?.badges ?? []).some(isMembersOnlyBadge));
}

/**
 * Normalise any node a feed can hand back, filling in the channel snippet when
 * the node itself does not carry one (channel listings).
 */
export function normalizeFeedVideo(node: any, channel?: NormalizedChannelSnippet): NormalizedVideo {
  const snippet = channel ?? normalizeChannelSnippet({});
  if (node?.type === "LockupView") return normalizeLockup(node, snippet);
  if (node?.type === "ShortsLockupView") return normalizeShortsLockup(node, snippet);

  const video = normalizeVideo(node);
  return channel ? { ...video, channel } : video;
}

// ── Watch-page recommendations ────────────────────────────

/**
 * The watch page's "next" feed now answers `LockupView` nodes, which differ
 * from the `Video`/`CompactVideo` renderers the listing endpoints parse:
 *
 * - the id is `content_id` and the duration a thumbnail badge (`duration`);
 * - the channel is a plain text row, *without* a channel id, so the card can
 *   name it but not link it (YouTube does the same on the watch page);
 * - views and age are compact strings in the second metadata row ("2M",
 *   "1y ago"), not the verbose "1,234 views"/"23 hours ago" of search results.
 *
 * Playlists, mixes and shorts use the same renderer with a different
 * `content_type`; they are not videos, so they are dropped from the shelf.
 */
export function normalizeRelatedVideo(node: any): NormalizedVideo | null {
  if (node?.type !== "LockupView") {
    // Keep a fallback for clients YouTube still answers with classic renderers.
    const video = normalizeVideo(node);
    return video.id ? video : null;
  }

  if (node.content_type && node.content_type !== "VIDEO") return null;

  const id = String(node.content_id ?? "");
  if (!id) return null;

  const rows: string[][] = (node.metadata?.metadata?.metadata_rows ?? []).map((row: any) =>
    (row?.metadata_parts ?? [])
      .map((part: any) => textOf(part?.text))
      .filter((text: any): text is string => Boolean(text)),
  );
  // Row 1 is the channel; row 2 mixes the view count with the age.
  const channelName = rows[0]?.[0] ?? "";
  const stats = rows[1] ?? [];
  const publishedText = stats.find((text) => /ago$/i.test(text)) ?? null;
  const viewsText = stats.find((text) => !/ago$/i.test(text)) ?? null;
  const overlayText = (node.content_image?.overlays ?? [])
    .flatMap((overlay: any) => (overlay?.badges ?? []).map((badge: any) => textOf(badge)))
    .filter(Boolean)
    .join(" ");

  return {
    id,
    title: decodeHtmlEntities(String(node.metadata?.title?.toString?.() ?? "")),
    description: null,
    // Lockup thumbnails come largest first; cards pick the *last* entry as
    // their best image, so store them smallest first like the listings do.
    thumbnails: normalizeThumbnails(node.content_image?.image).sort((a, b) => a.width - b.width),
    channel: {
      id: "",
      name: channelName,
      handle: null,
      thumbnails: normalizeThumbnails(node.metadata?.image?.avatar?.image),
    },
    duration: Number(node.duration?.seconds ?? 0),
    viewCount: parseCompactCount(viewsText),
    publishedAt: parseRelativeDate(publishedText),
    isLive:
      /\blive\b/i.test(overlayText) || rows.some((row) => row.some((text) => /^live$/i.test(text))),
  };
}

// ── Shorts and playlists ───────────────────────────────────

/**
 * Shelf shorts carry their id on the reel watch endpoint; the `entity_id` only
 * repeats it ("shorts-shelf-item-<id>"). Titles and view counts live in the
 * overlay metadata rather than the metadata rows videos use.
 */
export function normalizeShort(node: any): NormalizedShort {
  const id =
    node?.on_tap_endpoint?.payload?.videoId ??
    String(node?.entity_id ?? "").replace(/^shorts-shelf-item-/, "");
  const accessibilityViews = String(node?.accessibility_text ?? "").match(
    /[\d.,]+\s*(?:thousand|million|billion|[KMB])?\s+views?\b/i,
  );

  return {
    id: String(id),
    title: decodeHtmlEntities(String(node?.overlay_metadata?.primary_text?.toString?.() ?? "")),
    thumbnails: normalizeThumbnails(node?.thumbnail_view_model?.image ?? node?.thumbnail),
    viewCount:
      parseCompactCount(node?.overlay_metadata?.secondary_text?.toString?.()) ??
      parseCompactCount(accessibilityViews?.[0]),
  };
}

/** Playlist cards label their item count in a thumbnail badge ("24 videos"). */
function playlistCountText(node: any): string | null {
  const overlays =
    node?.content_image?.primary_thumbnail?.overlays ?? node?.content_image?.overlays ?? [];
  for (const overlay of overlays) {
    for (const badge of overlay?.badges ?? []) {
      const text = textOf(badge) ?? badge?.text?.toString?.() ?? null;
      if (text && /video/i.test(text)) return text;
    }
  }
  return null;
}

/**
 * Channel playlist tabs return `LockupView`s whose image is a
 * `CollectionThumbnailView`: the picture sits under `primary_thumbnail` and the
 * item count in a thumbnail badge, not in the video-shaped fields. Older
 * layouts still answer `GridPlaylist`, whose fields are flat.
 */
export function normalizeFeedPlaylist(
  node: any,
  channel: NormalizedChannelSnippet,
): NormalizedPlaylist {
  if (node?.type === "GridPlaylist") {
    return {
      id: String(node.id ?? ""),
      title: String(textOf(node.title) ?? ""),
      thumbnails: normalizeThumbnails(node.thumbnails),
      videoCount: parseCompactCount(textOf(node.video_count)),
      channel,
    };
  }

  return {
    id: String(node?.content_id ?? ""),
    title: decodeHtmlEntities(String(node?.metadata?.title?.toString?.() ?? "")),
    thumbnails: normalizeThumbnails(
      node?.content_image?.primary_thumbnail?.image ?? node?.content_image?.image,
    ),
    videoCount: parseCompactCount(playlistCountText(node)),
    channel,
  };
}

/** Playlist header; the videos are normalised separately by the route. */
export function normalizePlaylistDetails(playlistInfo: any, id: string): NormalizedPlaylistDetails {
  const info = playlistInfo ?? {};
  const author = info.author;
  // "Last updated on Oct 27, 2026" is loose enough for Date, but not all
  // locales phrase it that way, so an unparseable value is simply null.
  const updated = info.last_updated ? new Date(info.last_updated) : null;

  return {
    id,
    title: decodeHtmlEntities(String(info.title ?? "")),
    description: info.description ? decodeHtmlEntities(String(info.description)) : null,
    channel: {
      id: String(author?.id ?? ""),
      name: decodeHtmlEntities(String(author?.name ?? "")),
      handle: handleFromProfileUrl(author?.url),
      thumbnails: normalizeThumbnails(author?.thumbnails),
    },
    thumbnails: normalizeThumbnails(info.thumbnails),
    videoCount: parseCompactCount(info.total_items),
    viewCount: parseCompactCount(info.views),
    lastUpdated: updated && !Number.isNaN(updated.getTime()) ? updated.toISOString() : null,
  };
}

// ── Comments ───────────────────────────────────────────────

/**
 * A `CommentThread` wraps the comment in `comment`, and YouTube also sends
 * threads without one (retired items, continuations), so drop those instead of
 * emitting empty entries.
 */
export function normalizeComment(thread: any): NormalizedComment | null {
  const comment = thread?.comment;
  if (!comment?.comment_id) return null;

  const author = comment.author;
  return {
    id: String(comment.comment_id),
    author: {
      id: author?.id ? String(author.id) : null,
      name: decodeHtmlEntities(String(author?.name ?? "")),
      handle: handleFromProfileUrl(author?.url),
      thumbnails: normalizeThumbnails(author?.thumbnails),
      isChannelOwner: Boolean(comment.author_is_channel_owner),
      isMember: Boolean(comment.is_member),
    },
    content: decodeHtmlEntities(String(comment.content?.toString?.() ?? "")),
    likeCount: parseCompactCount(comment.like_count),
    replyCount: parseCompactCount(comment.reply_count),
    publishedAt: parseRelativeDate(comment.published_time),
    isPinned: Boolean(comment.is_pinned),
    isHearted: Boolean(comment.is_hearted),
  };
}

/**
 * The comments header carries the total count, but only on a first page —
 * continuation pages are just another batch of threads.
 */
export function normalizeCommentsPage(page: any): {
  items: NormalizedComment[];
  estimatedResults: number | null;
} {
  const items = (page?.contents ?? [])
    .map((thread: any) => normalizeComment(thread))
    .filter((comment: NormalizedComment | null): comment is NormalizedComment => comment !== null);

  return {
    items,
    estimatedResults: parseCompactCount(page?.header?.comments_count?.toString?.()),
  };
}
