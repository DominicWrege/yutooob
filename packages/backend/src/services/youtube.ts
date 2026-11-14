import { Innertube, UniversalCache } from "youtubei.js";
import {
  normalizeChannel,
  normalizeFeedVideo,
  type NormalizedChannel,
  type NormalizedChannelSnippet,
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
}

export interface ChannelVideosPage {
  items: NormalizedVideo[];
  continuation: string | null;
}

/**
 * A channel feed holds its parsed page, so caching it also costs memory. Keep
 * the window small: the subscription feed reuses the same entries, and an
 * evicted channel is one cheap browse call.
 */
const CHANNEL_FEED_TTL_MS = 5 * 60 * 1000;
const CHANNEL_FEED_CACHE_LIMIT = 24;
const channelFeeds = new Map<string, { expiresAt: number; entry: ChannelFeed }>();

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
export async function getChannelFeed(channelId: string): Promise<ChannelFeed> {
  const cached = channelFeeds.get(channelId);
  if (cached && cached.expiresAt > Date.now()) return cached.entry;

  const yt = await getInnertube();
  const channel = await yt.getChannel(channelId);
  const channelView = normalizeChannel(channel);
  const feed = await channel.getVideos();
  const snippet = snippetOf(channelView, channelId);

  const items = (feed.videos ?? []).map((node: any) => normalizeFeedVideo(node, snippet));
  const entry: ChannelFeed = { channel: channelView, items, feed };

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
    const items = (feed.videos ?? []).map((node: any) => normalizeFeedVideo(node, snippet));

    return { items, continuation: saveCursor(feed, snippet) };
  }

  if (!channelId) return null;

  const entry = await getChannelFeed(channelId);
  const snippet = snippetOf(entry.channel, channelId);
  return { items: entry.items, continuation: saveCursor(entry.feed, snippet) };
}
