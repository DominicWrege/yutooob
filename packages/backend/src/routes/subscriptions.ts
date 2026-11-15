import { Hono } from "hono";
import { zValidator } from "@hono/zod-validator";
import { z } from "zod";
import { HttpError } from "../lib/errors.js";
import { logger } from "../lib/logger.js";
import type { NormalizedVideo } from "../lib/normalize.js";
import { requireAuth, type AppEnv } from "../middleware/auth.js";
import {
  buildSubscriptionsOpml,
  OpmlParseError,
  OPML_MAX_BYTES,
  OPML_MAX_ENTRIES,
  parseSubscriptionsOpml,
} from "../services/opml.js";
import {
  addSubscription,
  listSubscriptions,
  removeSubscription,
  type SubscriptionView,
} from "../services/subscriptions.js";
import { getChannelFeed } from "../services/youtube.js";

/** How many subscribed channels to refresh in parallel. */
const FEED_BATCH_SIZE = 5;
/** Videos per feed page. */
const FEED_PAGE_SIZE = 24;
/** Ceiling on the merged feed, so a huge subscription list stays bounded. */
const FEED_MAX_ITEMS = 300;

/**
 * The feed is merged and sorted in memory, so its cursor is an offset into that
 * ordering rather than a YouTube continuation. It is opaque to the client and
 * unsigned: tampering can only produce a page of the same public feed.
 */
function encodeOffset(offset: number): string {
  return Buffer.from(`offset:${offset}`).toString("base64url");
}

function decodeOffset(cursor: string | undefined): number {
  if (!cursor) return 0;
  const raw = Buffer.from(cursor, "base64url").toString("utf8");
  const match = /^offset:(\d+)$/.exec(raw);
  return match ? Number(match[1]) : -1;
}

/** Fetch every subscribed channel (from cache where warm) and merge newest first. */
async function collectRecent(subs: SubscriptionView[]): Promise<NormalizedVideo[]> {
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
  return items.slice(0, FEED_MAX_ITEMS);
}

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

// GET /api/subscriptions/opml — the subscription list as an OPML document.
subscriptions.get("/opml", async (c) => {
  const channels = await listSubscriptions(c.get("userId"));
  const opml = buildSubscriptionsOpml(channels);

  c.header("Content-Type", "text/x-opml; charset=utf-8");
  c.header("Content-Disposition", 'attachment; filename="yutooob-subscriptions.opml"');
  return c.body(opml);
});

// POST /api/subscriptions/opml — import channels from an OPML document.
subscriptions.post("/opml", async (c) => {
  const declaredLength = Number(c.req.header("content-length") ?? 0);
  if (declaredLength > OPML_MAX_BYTES) {
    throw new HttpError(413, "PayloadTooLarge", "OPML document is too large (max 1 MB)");
  }

  const document = await c.req.text();
  if (Buffer.byteLength(document, "utf8") > OPML_MAX_BYTES) {
    throw new HttpError(413, "PayloadTooLarge", "OPML document is too large (max 1 MB)");
  }

  let parsed;
  try {
    parsed = parseSubscriptionsOpml(document);
  } catch (err) {
    if (err instanceof OpmlParseError) {
      throw new HttpError(400, "InvalidOpml", err.message);
    }
    throw err;
  }

  if (parsed.entries.length > OPML_MAX_ENTRIES) {
    throw new HttpError(
      400,
      "TooManyChannels",
      `OPML lists too many channels (max ${OPML_MAX_ENTRIES})`,
    );
  }

  const userId = c.get("userId");
  let imported = 0;
  let skipped = 0;

  for (const entry of parsed.entries) {
    const { created } = await addSubscription(userId, {
      channelId: entry.channelId,
      channelName: entry.name,
      channelThumbnail: null,
    });
    if (created) imported += 1;
    else skipped += 1;
  }

  logger.info(
    { userId, imported, skipped, invalid: parsed.invalid },
    "subscriptions: imported OPML",
  );

  return c.json({
    imported,
    skipped,
    invalid: parsed.invalid,
    total: parsed.entries.length,
  });
});

// GET /api/subscriptions/feed?continuation=...
subscriptions.get(
  "/feed",
  zValidator("query", z.object({ continuation: z.string().min(1).optional() })),
  async (c) => {
    const { continuation } = c.req.valid("query");
    const offset = decodeOffset(continuation);
    if (offset < 0) {
      throw new HttpError(400, "InvalidCursor", "Cursor is not valid");
    }

    const merged = await collectRecent(await listSubscriptions(c.get("userId")));
    const items = merged.slice(offset, offset + FEED_PAGE_SIZE);
    const nextOffset = offset + items.length;

    return c.json({
      items,
      continuation: nextOffset < merged.length ? encodeOffset(nextOffset) : null,
      estimatedResults: merged.length,
    });
  },
);

export { subscriptions };
