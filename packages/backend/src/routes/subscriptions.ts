import { Hono } from "hono";
import { zValidator } from "@hono/zod-validator";
import { z } from "zod";
import { HttpError } from "../lib/errors.js";
import { logger } from "../lib/logger.js";
import type { NormalizedVideo } from "../lib/normalize.js";
import { requireAuth, type AppEnv } from "../middleware/auth.js";
import {
  addSubscription,
  listSubscriptions,
  removeSubscription,
} from "../services/subscriptions.js";
import { getChannelFeed } from "../services/youtube.js";

/** How many subscribed channels to refresh in parallel. */
const FEED_BATCH_SIZE = 5;
/** Videos returned per feed page; the feed has no cursor yet. */
const FEED_LIMIT = 60;

const subscribeSchema = z.object({
  channelId: z.string().min(1),
  channelName: z.string().min(1),
  channelThumbnail: z.string().url().nullish(),
});

const subscriptions = new Hono<AppEnv>();

subscriptions.onError((err, c) => {
  if (err instanceof HttpError) {
    return c.json({ error: err.code, message: err.message }, err.status);
  }
  logger.error({ err }, "subscriptions request failed");
  return c.json({ error: "Internal Server Error", message: "Something went wrong" }, 500);
});

subscriptions.use("*", requireAuth);

// GET /api/subscriptions — subscribed channels, newest first.
subscriptions.get("/", async (c) => {
  return c.json({ channels: await listSubscriptions(c.get("userId")) });
});

// POST /api/subscriptions — subscribe to a channel.
subscriptions.post("/", zValidator("json", subscribeSchema), async (c) => {
  const body = c.req.valid("json");
  const { created, subscription } = await addSubscription(c.get("userId"), body);

  if (!created) {
    throw new HttpError(
      409,
      "AlreadySubscribed",
      `Already subscribed to ${subscription.channelName}`,
    );
  }

  return c.json(subscription, 201);
});

// DELETE /api/subscriptions/:channelId
subscriptions.delete("/:channelId", async (c) => {
  const removed = await removeSubscription(c.get("userId"), c.req.param("channelId"));
  if (!removed) {
    throw new HttpError(404, "NotFound", "Subscription not found");
  }

  return c.body(null, 204);
});

// GET /api/subscriptions/feed — recent uploads from subscribed channels.
subscriptions.get("/feed", async (c) => {
  const subs = await listSubscriptions(c.get("userId"));

  const items: NormalizedVideo[] = [];
  for (let offset = 0; offset < subs.length; offset += FEED_BATCH_SIZE) {
    const batch = subs.slice(offset, offset + FEED_BATCH_SIZE);
    const settled = await Promise.allSettled(batch.map((sub) => getChannelFeed(sub.channelId)));

    for (const [index, result] of settled.entries()) {
      if (result.status === "fulfilled") {
        items.push(...result.value.items);
      } else {
        logger.warn(
          { err: result.reason, channelId: batch[index]?.channelId },
          "subscription feed: channel unavailable",
        );
      }
    }
  }

  items.sort((a, b) => (b.publishedAt ?? "").localeCompare(a.publishedAt ?? ""));

  return c.json({
    items: items.slice(0, FEED_LIMIT),
    continuation: null,
    estimatedResults: null,
  });
});

export { subscriptions };
