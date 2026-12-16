import { Hono } from "hono";
import { zValidator } from "@hono/zod-validator";
import { z } from "zod";
import { HttpError } from "../lib/errors.js";
import { logger } from "../lib/logger.js";
import { requireAuth, type AppEnv } from "../middleware/auth.js";
import { HISTORY_PAGE_SIZE, listWatchHistory } from "../services/watchHistory.js";

/** The same opaque offset cursor shape the subscription feed uses. */
function encodeOffset(offset: number): string {
  return Buffer.from(`offset:${offset}`).toString("base64url");
}

function decodeOffset(cursor: string | undefined): number {
  if (!cursor) return 0;
  const raw = Buffer.from(cursor, "base64url").toString("utf8");
  const match = /^offset:(\d+)$/.exec(raw);
  return match ? Number(match[1]) : -1;
}

/**
 * A signed-in viewer's history, most recently watched first. Recording happens
 * when the watch page loads a video's metadata, so this only reads.
 */
const history = new Hono<AppEnv>();

history.onError((err, c) => {
  if (err instanceof HttpError) {
    return c.json({ error: err.code, message: err.message }, err.status);
  }
  logger.error({ err }, "watch history request failed");
  return c.json({ error: "Internal Server Error", message: "Something went wrong" }, 500);
});

history.use("*", requireAuth);

history.get(
  "/",
  zValidator("query", z.object({ continuation: z.string().min(1).optional() })),
  async (c) => {
    const offset = decodeOffset(c.req.valid("query").continuation);
    if (offset < 0) {
      throw new HttpError(400, "InvalidCursor", "Cursor is not valid");
    }

    const page = await listWatchHistory(c.get("userId"), offset);
    return c.json({
      items: page.items,
      continuation: page.hasMore ? encodeOffset(offset + HISTORY_PAGE_SIZE) : null,
      estimatedResults: null,
    });
  },
);

export { history };
