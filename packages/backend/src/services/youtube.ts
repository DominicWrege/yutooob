import { Innertube, UniversalCache } from "youtubei.js";
import {
  normalizeChannel,
  normalizeFeedVideo,
  type NormalizedChannel,
  type NormalizedVideo,
} from "../lib/normalize.js";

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
}

const CHANNEL_FEED_TTL_MS = 5 * 60 * 1000;
const CHANNEL_FEED_CACHE_LIMIT = 200;
const channelFeeds = new Map<string, { expiresAt: number; feed: ChannelFeed }>();

/**
 * Channel metadata and its latest uploads come from the same browse call, so
 * fetch and cache them together: the channel endpoints and the subscription
 * feed all read this cache.
 */
export async function getChannelFeed(channelId: string): Promise<ChannelFeed> {
  const cached = channelFeeds.get(channelId);
  if (cached && cached.expiresAt > Date.now()) return cached.feed;

  const yt = await getInnertube();
  const channel = await yt.getChannel(channelId);
  const channelView = normalizeChannel(channel);
  const feed = await channel.getVideos();

  const snippet = {
    id: channelView.id || channelId,
    name: channelView.name,
    handle: channelView.handle,
    thumbnails: channelView.thumbnails,
  };

  const items = (feed.videos ?? []).map((node: any) => normalizeFeedVideo(node, snippet));
  const result: ChannelFeed = { channel: channelView, items };

  if (channelFeeds.size >= CHANNEL_FEED_CACHE_LIMIT) {
    const oldest = channelFeeds.keys().next().value;
    if (oldest !== undefined) channelFeeds.delete(oldest);
  }
  channelFeeds.set(channelId, { expiresAt: Date.now() + CHANNEL_FEED_TTL_MS, feed: result });

  return result;
}
