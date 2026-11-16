import { Hono } from "hono";
import { zValidator } from "@hono/zod-validator";
import { z } from "zod";
import { HttpError } from "../lib/errors.js";
import { logger } from "../lib/logger.js";
import { requireAuth, type AppEnv } from "../middleware/auth.js";
import { getWatchProgress, saveWatchProgress } from "../services/watchProgress.js";

/**
 * Per-account playback positions. The watch page reads one on open and writes
 * the current time every few seconds, so a half-watched video resumes where it
 * was left, on any device. Anonymous viewing has no row to hang the position on
 * and simply gets no resume.
 */
const progress = new Hono<AppEnv>();

progress.onError((err, c) => {
  if (err instanceof HttpError) {
    return c.json({ error: err.code, message: err.message }, err.status);
  }
  logger.error({ err }, "watch progress request failed");
  return c.json({ error: "Internal Server Error", message: "Something went wrong" }, 500);
});

progress.use("*", requireAuth);

const videoId = z.string().regex(/^[A-Za-z0-9_-]{11}$/, "Invalid video id");
const progressBody = z.object({
  position: z.number().finite().min(0),
  duration: z.number().finite().min(0),
});

// GET /api/progress/:videoId — the saved position, or null.
progress.get("/:videoId", zValidator("param", z.object({ videoId })), async (c) => {
  const stored = await getWatchProgress(c.get("userId"), c.req.valid("param").videoId);
  return c.json({ progress: stored });
});

// PUT /api/progress/:videoId — save the current position. A position at the
// very end (or back at the start) clears the row instead of storing it.
progress.put(
  "/:videoId",
  zValidator("param", z.object({ videoId })),
  zValidator("json", progressBody),
  async (c) => {
    const { videoId: id } = c.req.valid("param");
    const { position, duration } = c.req.valid("json");
    const stored = await saveWatchProgress(c.get("userId"), id, position, duration);
    return c.json({ progress: stored });
  },
);

export { progress };
