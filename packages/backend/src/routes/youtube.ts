import { Hono } from "hono";
import { zValidator } from "@hono/zod-validator";
import { z } from "zod";
import { getInnertube } from "../services/youtube.js";
import { normalizeVideo, normalizeVideoDetails } from "../lib/normalize.js";
import { logger } from "../lib/logger.js";

const youtube = new Hono();

// GET /api/youtube/search?q=...
youtube.get(
  "/search",
  zValidator("query", z.object({ q: z.string().min(1) })),
  async (c) => {
    const { q } = c.req.valid("query");
    const yt = await getInnertube();

    try {
      const results = await yt.search(q);

      const videos = (results.results ?? [])
        .filter((item: any) => item.type === "Video")
        .map((item: any) => normalizeVideo(item));

      return c.json({
        items: videos,
        estimatedResults: results.estimated_results ?? null,
      });
    } catch (err) {
      logger.error({ err, query: q }, "search failed");
      return c.json({ error: "Search failed" }, 502);
    }
  },
);

// GET /api/youtube/video/:id
youtube.get("/video/:id", async (c) => {
  const videoId = c.req.param("id");
  const yt = await getInnertube();

  try {
    const info = await yt.getInfo(videoId);
    const details = normalizeVideoDetails(info);

    return c.json(details);
  } catch (err) {
    logger.error({ err, videoId }, "video fetch failed");
    return c.json({ error: "Video not found or unavailable" }, 404);
  }
});

export { youtube };
