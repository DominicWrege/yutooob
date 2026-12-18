import { Innertube, UniversalCache } from "youtubei.js";
import {
  isMembersOnly,
  normalizeChannel,
  normalizeFeedPlaylist,
  normalizeFeedVideo,
  normalizeRelatedVideo,
  normalizeShort,
  normalizePlaylistDetails,
  type NormalizedChannel,
  type NormalizedChannelSnippet,
  type NormalizedPlaylist,
  type NormalizedPlaylistDetails,
  type NormalizedShort,
  type NormalizedVideo,
} from "../lib/normalize.js";
import { continueFeed, saveCursor } from "./cursors.js";

let innertube: Innertube | null = null;

export async function getInnertube(): Promise<Innertube> {
  if (!innertube) {
    innertube = await Innertube.create({
      generate_session_locally: true,
      enable_session_cache: true,
      cache: new UniversalCache(false), // false = in-memory only; swap for persistent later
    });
  }
  return innertube;
}

export interface ChannelFeed {
  channel: NormalizedChannel;
  items: NormalizedVideo[];
  /** Raw browse feed, kept so later pages can be requested through a cursor. */
  feed: unknown;
  /** The live Channel object, so the other tabs need not refetch the home page. */
  node: any;
}

export interface ChannelVideosPage {
  items: NormalizedVideo[];
  continuation: string | null;
}

export interface ChannelShortsPage {
  items: NormalizedShort[];
  continuation: string | null;
}

export interface ChannelPlaylistsPage {
  items: NormalizedPlaylist[];
  continuation: string | null;
}

export interface PlaylistPage {
  playlist: NormalizedPlaylistDetails;
  items: NormalizedVideo[];
  continuation: string | null;
}

/**
 * A channel feed holds its parsed page, so caching it also costs memory. Keep
 * the window small: channel pages hit one or two channels at a time, and an
 * evicted channel is one cheap browse call. The subscription feed does not use
 * this cache for its merged list — it reads the persisted rows in
 * `channelUploads.ts` — so eviction there is harmless.
 */
const CHANNEL_FEED_TTL_MS = 5 * 60 * 1000;
const CHANNEL_FEED_CACHE_LIMIT = 24;
const channelFeeds = new Map<string, { expiresAt: number; entry: ChannelFeed }>();
/** One request per channel at a time, however many callers ask for it. */
const channelFeedRequests = new Map<string, Promise<ChannelFeed>>();

function snippetOf(channel: NormalizedChannel, fallbackId: string): NormalizedChannelSnippet {
  return {
    id: channel.id || fallbackId,
    name: channel.name,
    handle: channel.handle,
    thumbnails: channel.thumbnails,
  };
}

/**
 * Channel metadata and its latest uploads come from the same browse call, so
 * fetch and cache them together: the channel endpoints and the subscription
 * feed all read this cache.
 */
export function getChannelFeed(channelId: string): Promise<ChannelFeed> {
  const cached = channelFeeds.get(channelId);
  if (cached && cached.expiresAt > Date.now()) return Promise.resolve(cached.entry);

  const pending = channelFeedRequests.get(channelId);
  if (pending) return pending;

  const request = fetchChannelFeed(channelId).finally(() => channelFeedRequests.delete(channelId));
  channelFeedRequests.set(channelId, request);
  return request;
}

function feedVideos(
  nodes: any[] | undefined,
  snippet: NormalizedChannelSnippet,
): NormalizedVideo[] {
  return (nodes ?? [])
    .filter((node) => !isMembersOnly(node))
    .map((node) => normalizeFeedVideo(node, snippet));
}

async function fetchChannelFeed(channelId: string): Promise<ChannelFeed> {
  const yt = await getInnertube();
  const channel = await yt.getChannel(channelId);
  const channelView = normalizeChannel(channel);
  const snippet = snippetOf(channelView, channelId);

  // Channels that only publish shorts have no uploads tab at all; asking for it
  // throws, so treat them as a channel with nothing to list.
  const feed = channel.has_videos ? await channel.getVideos() : null;
  const items = feedVideos(feed?.videos, snippet);
  const entry: ChannelFeed = { channel: channelView, items, feed, node: channel };

  if (channelFeeds.size >= CHANNEL_FEED_CACHE_LIMIT) {
    const oldest = channelFeeds.keys().next().value;
    if (oldest !== undefined) channelFeeds.delete(oldest);
  }
  channelFeeds.set(channelId, { expiresAt: Date.now() + CHANNEL_FEED_TTL_MS, entry });

  return entry;
}

/**
 * One page of a channel's uploads. The first page comes from the cached feed;
 * later pages resume through a cursor, carrying the channel snippet so the
 * videos still know which channel they belong to.
 */
export async function getChannelVideosPage(
  channelId: string | undefined,
  cursor?: string,
): Promise<ChannelVideosPage | null> {
  if (cursor) {
    const resumed = await continueFeed(cursor);
    if (!resumed) return null;

    const feed = resumed.feed as any;
    const snippet = resumed.data as NormalizedChannelSnippet;
    const items = feedVideos(feed.videos, snippet);

    return { items, continuation: saveCursor(feed, snippet) };
  }

  if (!channelId) return null;

  const entry = await getChannelFeed(channelId);
  const snippet = snippetOf(entry.channel, channelId);
  return { items: entry.items, continuation: saveCursor(entry.feed, snippet) };
}

/**
 * A channel tab resumed from a cursor. The continuation objects are generic
 * feeds, so they expose the same `videos`/`playlists` getters as the tab page.
 */
export async function getChannelShortsPage(
  channelId: string,
  cursor?: string,
): Promise<ChannelShortsPage | null> {
  if (cursor) {
    const resumed = await continueFeed(cursor);
    if (!resumed) return null;

    const feed = resumed.feed as any;
    return {
      items: (feed.videos ?? []).map((node: any) => normalizeShort(node)),
      continuation: saveCursor(feed),
    };
  }

  const { node } = await getChannelFeed(channelId);
  if (!node.has_shorts) return { items: [], continuation: null };

  const feed: any = await node.getShorts();
  return {
    items: (feed.videos ?? []).map((entry: any) => normalizeShort(entry)),
    continuation: saveCursor(feed),
  };
}

export async function getChannelPlaylistsPage(
  channelId: string,
  cursor?: string,
): Promise<ChannelPlaylistsPage | null> {
  if (cursor) {
    const resumed = await continueFeed(cursor);
    if (!resumed) return null;

    const feed = resumed.feed as any;
    const snippet = resumed.data as NormalizedChannelSnippet;
    return {
      items: (feed.playlists ?? []).map((node: any) => normalizeFeedPlaylist(node, snippet)),
      continuation: saveCursor(feed, snippet),
    };
  }

  const entry = await getChannelFeed(channelId);
  const snippet = snippetOf(entry.channel, channelId);
  if (!entry.node.has_playlists) return { items: [], continuation: null };

  const feed: any = await entry.node.getPlaylists();
  return {
    items: (feed.playlists ?? []).map((node: any) => normalizeFeedPlaylist(node, snippet)),
    continuation: saveCursor(feed, snippet),
  };
}

/**
 * A playlist is a header plus paged videos. Continuation responses only contain
 * the items, so later pages carry the header in the cursor.
 */
export async function getPlaylistPage(
  playlistId: string,
  cursor?: string,
): Promise<PlaylistPage | null> {
  if (cursor) {
    const resumed = await continueFeed(cursor);
    if (!resumed) return null;

    const feed = resumed.feed as any;
    const details = resumed.data as NormalizedPlaylistDetails;
    const items = feedVideos(feed.items, details.channel);
    return { playlist: details, items, continuation: saveCursor(feed, details) };
  }

  const yt = await getInnertube();
  const playlist = await yt.getPlaylist(playlistId);
  const details = normalizePlaylistDetails(playlist.info, playlistId);

  // A channel's auto-generated members-only playlist would page through
  // hundreds of hidden videos for nothing.
  if (playlistId.startsWith("UUMO")) {
    return { playlist: { ...details, videoCount: 0 }, items: [], continuation: null };
  }

  const items = feedVideos(playlist.items, details.channel);

  return { playlist: details, items, continuation: saveCursor(playlist, details) };
}

// ── Watch-page recommendations ────────────────────────────

export interface RelatedPage {
  items: NormalizedVideo[];
  continuation: string | null;
}

/**
 * `watch_next_feed` is not a page object with its own continuation: YouTube.js
 * exposes the next page through `getWatchNextContinuation()`, which advances the
 * `VideoInfo` in place. Wrap it in the feed shape the cursor service expects,
 * and read the feed through the getter so every page sees the current state.
 */
interface RelatedFeed {
  readonly has_continuation: boolean;
  readonly watch_next_feed: any[];
  getContinuation(): Promise<unknown>;
}

function relatedFeed(info: any): RelatedFeed {
  return {
    get has_continuation() {
      return Boolean(info.wn_has_continuation);
    },
    get watch_next_feed() {
      return (info.watch_next_feed ?? []) as any[];
    },
    async getContinuation() {
      await info.getWatchNextContinuation();
      return relatedFeed(info);
    },
  };
}

function relatedItems(nodes: any[], currentVideoId: string): NormalizedVideo[] {
  const seen = new Set<string>([currentVideoId]);
  const items: NormalizedVideo[] = [];

  for (const node of nodes) {
    if (isMembersOnly(node)) continue;
    const video = normalizeRelatedVideo(node);
    if (!video || seen.has(video.id)) continue;
    seen.add(video.id);
    items.push(video);
  }

  return items;
}

/**
 * The first page comes from the watch page's "next" feed; the playing video is
 * filtered out because YouTube never recommends the video being watched.
 */
export async function getRelatedPage(
  videoId: string,
  cursor?: string,
): Promise<RelatedPage | null> {
  let feed: RelatedFeed;

  if (cursor) {
    const resumed = await continueFeed(cursor);
    if (!resumed) return null;
    feed = resumed.feed as RelatedFeed;
  } else {
    const yt = await getInnertube();
    feed = relatedFeed(await yt.getInfo(videoId));
  }

  return {
    items: relatedItems(feed.watch_next_feed, videoId),
    continuation: saveCursor(feed),
  };
}
