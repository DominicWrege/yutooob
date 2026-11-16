import { Hono } from "hono";
import { zValidator } from "@hono/zod-validator";
import { z } from "zod";
import { config } from "../config.js";
import { getSponsorSegments } from "../services/sponsorBlock.js";

/**
 * SponsorBlock segments for one video.
 *
 * The browser never talks to SponsorBlock: this endpoint is the only path, so
 * the cache, the request budget and the rate-limit backoff apply to every
 * viewer. Segments are public data, so no session is required.
 */
const sponsorblock = new Hono();

const videoId = z.string().regex(/^[A-Za-z0-9_-]{11}$/, "Invalid video id");

sponsorblock.get("/:videoId", zValidator("param", z.object({ videoId })), async (c) => {
  const { videoId } = c.req.valid("param");

  // The client checks /api/config first, but a stale tab may still ask: answer
  // with "no segments" rather than an error, so playback is never disturbed.
  if (!config.sponsorBlock.enabled) {
    return c.json({ segments: [], fetchedAt: null, stale: false });
  }

  const result = await getSponsorSegments(videoId);

  // Segments only change as the crowd votes, and a viewer flipping between two
  // videos should not re-ask each time; the server cache is still authoritative.
  c.header("Cache-Control", "private, max-age=300");
  return c.json(result);
});

export { sponsorblock };
