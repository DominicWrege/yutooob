import { Hono } from "hono";
import { zValidator } from "@hono/zod-validator";
import { z } from "zod";
import { getChannelFeed, getChannelVideosPage, getInnertube } from "../services/youtube.js";
import { normalizeVideo, normalizeVideoDetails } from "../lib/normalize.js";
import { logger } from "../lib/logger.js";
import { continueFeed, saveCursor } from "../services/cursors.js";

const youtube = new Hono();

const videoId = z.string().regex(/^[A-Za-z0-9_-]{11}$/, "Invalid video id");
const channelId = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/, "Invalid channel id");

const searchSchema = z.object({
  q: z.string().min(1),
  continuation: z.string().min(1).optional(),
});

// GET /api/youtube/search?q=...&continuation=...
youtube.get("/search", zValidator("query", searchSchema), async (c) => {
  const { q, continuation } = c.req.valid("query");
  const yt = await getInnertube();

  try {
    let results: any;
    if (continuation) {
      const resumed = await continueFeed(continuation);
      if (!resumed) {
        return c.json({ error: "Search cursor expired", message: "Run the search again" }, 410);
      }
      results = resumed.feed;
    } else {
      results = await yt.search(q);
    }

    const videos = (results.results ?? [])
      .filter((item: any) => item.type === "Video")
      .map((item: any) => normalizeVideo(item));

    return c.json({
      items: videos,
      continuation: saveCursor(results),
      estimatedResults: results.estimated_results ?? null,
    });
  } catch (err) {
    logger.error({ err, query: q }, "search failed");
    return c.json({ error: "Search failed" }, 502);
  }
});

// GET /api/youtube/video/:id
youtube.get("/video/:id", zValidator("param", z.object({ id: videoId })), async (c) => {
  const videoIdParam = c.req.valid("param").id;
  const yt = await getInnertube();

  try {
    const info = await yt.getInfo(videoIdParam);
    const details = normalizeVideoDetails(info);

    return c.json(details);
  } catch (err) {
    logger.error({ err, videoId: videoIdParam }, "video fetch failed");
    return c.json({ error: "Video not found or unavailable" }, 404);
  }
});

// GET /api/youtube/channel/:id
youtube.get("/channel/:id", zValidator("param", z.object({ id: channelId })), async (c) => {
  const channelIdParam = c.req.valid("param").id;

  try {
    const { channel } = await getChannelFeed(channelIdParam);
    return c.json(channel);
  } catch (err) {
    logger.error({ err, channelId: channelIdParam }, "channel fetch failed");
    return c.json({ error: "Channel not found or unavailable" }, 404);
  }
});

// GET /api/youtube/channel/:id/videos?continuation=...
youtube.get(
  "/channel/:id/videos",
  zValidator("param", z.object({ id: channelId })),
  zValidator("query", z.object({ continuation: z.string().min(1).optional() })),
  async (c) => {
    const channelIdParam = c.req.valid("param").id;
    const { continuation } = c.req.valid("query");

    try {
      const page = await getChannelVideosPage(channelIdParam, continuation);
      if (!page) {
        return c.json({ error: "Channel cursor expired", message: "Reload the channel" }, 410);
      }

      return c.json({
        items: page.items,
        continuation: page.continuation,
        estimatedResults: null,
      });
    } catch (err) {
      logger.error({ err, channelId: channelIdParam }, "channel videos fetch failed");
      return c.json({ error: "Channel not found or unavailable" }, 404);
    }
  },
);

// GET /api/youtube/streaming/:videoId
youtube.get("/streaming/:videoId", zValidator("param", z.object({ videoId })), async (c) => {
  const videoIdParam = c.req.valid("param").videoId;
  const yt = await getInnertube();

  try {
    const info = await yt.getInfo(videoIdParam);
    const sd = (info as any).streaming_data;
    if (!sd || !sd.server_abr_streaming_url) {
      return c.json({ error: "No SABR streaming data available" }, 404);
    }

    // Extract format metadata for the SABR client
    const formats = (sd.adaptive_formats ?? []).map((f: any) => ({
      itag: f.itag,
      mimeType: f.mime_type,
      bitrate: f.bitrate,
      width: f.width ?? null,
      height: f.height ?? null,
      contentLength: f.content_length ?? null,
      fps: f.fps ?? null,
      audioChannels: f.audio_channels ?? null,
      audioSampleRate: f.audio_sample_rate ?? null,
      qualityLabel: f.quality_label ?? null,
    }));

    // Check player_response for ustreamerConfig
    const pr = (info as any).player_response?.streamingData;
    const ustreamerConfig = pr?.ustreamerConfig ?? null;

    // Client info from session (needed by googlevideo)
    const clientInfo = {
      clientName: (yt.session as any).client?.clientName ?? "WEB",
      clientVersion: (yt.session as any).client?.clientVersion ?? "2.0",
    };

    return c.json({
      serverAbrUrl: sd.server_abr_streaming_url,
      ustreamerConfig,
      formats,
      clientInfo,
    });
  } catch (err) {
    logger.error({ err, videoId: videoIdParam }, "streaming config failed");
    return c.json({ error: "Video not found or unavailable" }, 404);
  }
});

export { youtube };
