import { Hono } from "hono";
import { zValidator } from "@hono/zod-validator";
import { z } from "zod";
import { Utils } from "youtubei.js";
import {
  getChannelFeed,
  getChannelPlaylistsPage,
  getChannelShortsPage,
  getChannelVideosPage,
  getInnertube,
  getPlaylistPage,
  getRelatedPage,
} from "../services/youtube.js";
import {
  isMembersOnly,
  normalizeCommentsPage,
  normalizeVideo,
  normalizeVideoDetails,
} from "../lib/normalize.js";
import { logger } from "../lib/logger.js";
import { continueFeed, saveCursor } from "../services/cursors.js";
import { getPoToken } from "../services/poToken.js";
import { recordVideoView } from "../services/popularVideos.js";
import { recordWatchHistory } from "../services/watchHistory.js";
import { refreshSubscriptionSnapshot } from "../services/subscriptions.js";
import { optionalAuth, type AppEnv } from "../middleware/auth.js";

const youtube = new Hono<AppEnv>();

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
      .filter((item: any) => item.type === "Video" && !isMembersOnly(item))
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

const suggestionsSchema = z.object({ q: z.string().trim().min(1).max(200) });

async function fetchSuggestions(q: string): Promise<string[]> {
  try {
    const yt = await getInnertube();
    return await yt.getSearchSuggestions(q);
  } catch (err) {
    logger.warn({ err, query: q }, "search suggestions failed");
    return [];
  }
}

// GET /api/youtube/suggestions?q=...
// Also reachable as /api/youtube/search/suggestions for older callers.
youtube.get("/suggestions", zValidator("query", suggestionsSchema), async (c) => {
  const { q } = c.req.valid("query");
  return c.json({ suggestions: await fetchSuggestions(q) });
});
youtube.get("/search/suggestions", zValidator("query", suggestionsSchema), async (c) => {
  const { q } = c.req.valid("query");
  return c.json({ suggestions: await fetchSuggestions(q) });
});

// The backend already parsed base.js at startup. Only share the active
// player entry, never the session or an arbitrary client-supplied cache key.
youtube.get("/player/:id", async (c) => {
  const { player, cache } = (await getInnertube()).session;
  if (!player || player.player_id !== c.req.param("id")) return c.body(null, 204);

  const data = await cache?.get(player.player_id);
  if (!data) return c.body(null, 204);
  return c.body(data, 200, { "Content-Type": "application/octet-stream" });
});

// GET /api/youtube/video/:id
youtube.get(
  "/video/:id",
  optionalAuth,
  zValidator("param", z.object({ id: videoId })),
  async (c) => {
    const videoIdParam = c.req.valid("param").id;
    const yt = await getInnertube();

    try {
      const info = await yt.getInfo(videoIdParam);
      const details = normalizeVideoDetails(info);
      try {
        await recordVideoView(details);
      } catch (err) {
        logger.warn({ err, videoId: videoIdParam }, "popular videos: could not record view");
      }

      const userId = c.get("userId");
      if (userId) {
        try {
          await recordWatchHistory(userId, details);
        } catch (err) {
          logger.warn({ err, videoId: videoIdParam, userId }, "history: could not record watch");
        }
      }

      return c.json(details);
    } catch (err) {
      logger.error({ err, videoId: videoIdParam }, "video fetch failed");
      return c.json({ error: "Video not found or unavailable" }, 404);
    }
  },
);

// GET /api/youtube/related/:videoId?continuation=...
youtube.get(
  "/related/:videoId",
  zValidator("param", z.object({ videoId })),
  zValidator("query", z.object({ continuation: z.string().min(1).optional() })),
  async (c) => {
    const videoIdParam = c.req.valid("param").videoId;
    const { continuation } = c.req.valid("query");

    try {
      const page = await getRelatedPage(videoIdParam, continuation);
      if (!page) {
        return c.json(
          { error: "Recommendations cursor expired", message: "Reload the video" },
          410,
        );
      }

      return c.json({
        items: page.items,
        continuation: page.continuation,
        estimatedResults: null,
      });
    } catch (err) {
      logger.error({ err, videoId: videoIdParam }, "related videos fetch failed");
      return c.json({ error: "Video not found or unavailable" }, 404);
    }
  },
);

// GET /api/youtube/comments/:videoId?continuation=...&sort=top|new
youtube.get(
  "/comments/:videoId",
  zValidator("param", z.object({ videoId })),
  zValidator(
    "query",
    z.object({
      continuation: z.string().min(1).optional(),
      sort: z.enum(["top", "new"]).default("top"),
    }),
  ),
  async (c) => {
    const videoIdParam = c.req.valid("param").videoId;
    const { continuation, sort } = c.req.valid("query");
    const yt = await getInnertube();

    try {
      let page: any;
      // The total is a header on the first page only, so carry it in the cursor.
      let total: number | null = null;

      if (continuation) {
        const resumed = await continueFeed(continuation);
        if (!resumed) {
          return c.json({ error: "Comments cursor expired", message: "Reload the comments" }, 410);
        }
        page = resumed.feed;
        total = typeof resumed.data === "number" ? resumed.data : null;
      } else {
        page = await yt.getComments(videoIdParam, sort === "new" ? "NEWEST_FIRST" : "TOP_COMMENTS");
      }

      const normalized = normalizeCommentsPage(page);
      const estimatedResults = normalized.estimatedResults ?? total;

      return c.json({
        items: normalized.items,
        continuation: saveCursor(page, estimatedResults),
        estimatedResults,
      });
    } catch (err) {
      // YouTube answers a video with no readable comments (turned off, or the
      // thread is gone) with a page that has no items; the library surfaces that
      // as an error, but it is a result, not a failure.
      if (err instanceof Utils.InnertubeError && /did not have any content/i.test(err.message)) {
        return c.json({ items: [], continuation: null, estimatedResults: null });
      }

      logger.error({ err, videoId: videoIdParam }, "comments fetch failed");
      return c.json({ error: "Comments unavailable" }, 502);
    }
  },
);

// GET /api/youtube/channel/:id
youtube.get("/channel/:id", zValidator("param", z.object({ id: channelId })), async (c) => {
  const channelIdParam = c.req.valid("param").id;

  try {
    const { channel } = await getChannelFeed(channelIdParam);
    try {
      await refreshSubscriptionSnapshot(
        channelIdParam,
        channel.name,
        channel.thumbnails[0]?.url ?? null,
      );
    } catch (err) {
      logger.warn({ err, channelId: channelIdParam }, "channel: could not refresh subscriptions");
    }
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

// GET /api/youtube/channel/:id/shorts?continuation=...
youtube.get(
  "/channel/:id/shorts",
  zValidator("param", z.object({ id: channelId })),
  zValidator("query", z.object({ continuation: z.string().min(1).optional() })),
  async (c) => {
    const channelIdParam = c.req.valid("param").id;
    const { continuation } = c.req.valid("query");

    try {
      const page = await getChannelShortsPage(channelIdParam, continuation);
      if (!page) {
        return c.json({ error: "Channel cursor expired", message: "Reload the channel" }, 410);
      }

      return c.json({
        items: page.items,
        continuation: page.continuation,
        estimatedResults: null,
      });
    } catch (err) {
      logger.error({ err, channelId: channelIdParam }, "channel shorts fetch failed");
      return c.json({ error: "Channel not found or unavailable" }, 404);
    }
  },
);

// GET /api/youtube/channel/:id/playlists?continuation=...
youtube.get(
  "/channel/:id/playlists",
  zValidator("param", z.object({ id: channelId })),
  zValidator("query", z.object({ continuation: z.string().min(1).optional() })),
  async (c) => {
    const channelIdParam = c.req.valid("param").id;
    const { continuation } = c.req.valid("query");

    try {
      const page = await getChannelPlaylistsPage(channelIdParam, continuation);
      if (!page) {
        return c.json({ error: "Channel cursor expired", message: "Reload the channel" }, 410);
      }

      return c.json({
        items: page.items,
        continuation: page.continuation,
        estimatedResults: null,
      });
    } catch (err) {
      logger.error({ err, channelId: channelIdParam }, "channel playlists fetch failed");
      return c.json({ error: "Channel not found or unavailable" }, 404);
    }
  },
);

// GET /api/youtube/playlist/:id?continuation=...
youtube.get(
  "/playlist/:id",
  zValidator(
    "param",
    z.object({ id: z.string().regex(/^[A-Za-z0-9_-]{10,64}$/, "Invalid playlist id") }),
  ),
  zValidator("query", z.object({ continuation: z.string().min(1).optional() })),
  async (c) => {
    const playlistIdParam = c.req.valid("param").id;
    const { continuation } = c.req.valid("query");

    try {
      const page = await getPlaylistPage(playlistIdParam, continuation);
      if (!page) {
        return c.json({ error: "Playlist cursor expired", message: "Reload the playlist" }, 410);
      }

      return c.json({
        playlist: page.playlist,
        items: page.items,
        continuation: page.continuation,
        estimatedResults: page.playlist.videoCount,
      });
    } catch (err) {
      logger.error({ err, playlistId: playlistIdParam }, "playlist fetch failed");
      return c.json({ error: "Playlist not found or unavailable" }, 404);
    }
  },
);

// GET /api/youtube/po-token/:videoId
youtube.get("/po-token/:videoId", zValidator("param", z.object({ videoId })), async (c) => {
  const videoIdParam = c.req.valid("param").videoId;
  // `refresh=1` is sent when the streaming server rejected the cached token.
  const refresh = c.req.query("refresh") === "1";

  try {
    const token = await getPoToken(videoIdParam, { refresh });
    if (!token) {
      return c.json({ error: "Could not mint a PO token" }, 502);
    }
    return c.json({ token });
  } catch (err) {
    logger.error({ err, videoId: videoIdParam }, "PO token fetch failed");
    return c.json({ error: "Could not mint a PO token" }, 502);
  }
});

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
