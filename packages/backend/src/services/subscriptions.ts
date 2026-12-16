import { and, desc, eq } from "drizzle-orm";
import { db } from "../db/index.js";
import { subscriptions, type SubscriptionRow } from "../db/schema.js";
import { decodeHtmlEntities } from "../lib/htmlEntities.js";

export interface SubscriptionView {
  id: number;
  channelId: string;
  channelName: string;
  channelThumbnail: string | null;
  createdAt: string;
}

export interface SubscribeInput {
  channelId: string;
  channelName: string;
  channelThumbnail?: string | null;
}

export function toSubscriptionView(row: SubscriptionRow): SubscriptionView {
  return {
    id: row.id,
    channelId: row.channelId,
    channelName: decodeHtmlEntities(row.channelName),
    channelThumbnail: row.channelThumbnail,
    createdAt: row.createdAt,
  };
}

export async function listSubscriptions(userId: number): Promise<SubscriptionView[]> {
  const rows = await db
    .select()
    .from(subscriptions)
    .where(eq(subscriptions.userId, userId))
    .orderBy(desc(subscriptions.createdAt));

  return rows.map(toSubscriptionView);
}

/**
 * Keep the per-user snapshots current. The channel name and avatar are the
 * same for every subscriber, so one channel fetch can refresh all of them.
 */
export async function refreshSubscriptionSnapshot(
  channelId: string,
  channelName: string,
  channelThumbnail: string | null,
): Promise<void> {
  const values: { channelName?: string; channelThumbnail?: string } = {};
  if (channelName) values.channelName = channelName;
  if (channelThumbnail) values.channelThumbnail = channelThumbnail;
  if (Object.keys(values).length === 0) return;

  await db.update(subscriptions).set(values).where(eq(subscriptions.channelId, channelId));
}

/** Just the ids, for callers that only need to check membership. */
export async function listSubscriptionChannelIds(userId: number): Promise<string[]> {
  const rows = await db
    .select({ channelId: subscriptions.channelId })
    .from(subscriptions)
    .where(eq(subscriptions.userId, userId));

  return rows.map((row) => row.channelId);
}

/** Every channel anybody follows, for warming the uploads cache at startup. */
export async function listAllSubscribedChannelIds(): Promise<string[]> {
  const rows = await db.selectDistinct({ channelId: subscriptions.channelId }).from(subscriptions);

  return rows.map((row) => row.channelId);
}

/** Whether anybody at all still follows this channel; the cache row is shared. */
export async function isChannelFollowed(channelId: string): Promise<boolean> {
  const [row] = await db
    .select({ id: subscriptions.id })
    .from(subscriptions)
    .where(eq(subscriptions.channelId, channelId))
    .limit(1);

  return Boolean(row);
}

export async function findSubscription(
  userId: number,
  channelId: string,
): Promise<SubscriptionView | null> {
  const [row] = await db
    .select()
    .from(subscriptions)
    .where(and(eq(subscriptions.userId, userId), eq(subscriptions.channelId, channelId)))
    .limit(1);

  return row ? toSubscriptionView(row) : null;
}

/**
 * Subscribe, or report the existing row. `created` lets the route answer 201
 * versus 409 without a second round trip.
 */
export async function addSubscription(
  userId: number,
  input: SubscribeInput,
): Promise<{ created: boolean; subscription: SubscriptionView }> {
  const existing = await findSubscription(userId, input.channelId);
  if (existing) return { created: false, subscription: existing };

  const [row] = await db
    .insert(subscriptions)
    .values({
      userId,
      channelId: input.channelId,
      channelName: input.channelName,
      channelThumbnail: input.channelThumbnail ?? null,
      createdAt: new Date().toISOString(),
    })
    .onConflictDoNothing()
    .returning();

  // A concurrent request may have inserted the same channel between the lookup
  // and the insert; the unique index turns that into an empty result set.
  if (!row) {
    const current = await findSubscription(userId, input.channelId);
    if (!current) throw new Error("Subscription disappeared after conflict");
    return { created: false, subscription: current };
  }

  return { created: true, subscription: toSubscriptionView(row) };
}

/**
 * Subscribe to many channels at once — one query for the ones already followed
 * and one insert for the rest, rather than a lookup and an insert per channel.
 */
export async function addSubscriptions(
  userId: number,
  inputs: SubscribeInput[],
): Promise<{ imported: number; skipped: number }> {
  const unique = new Map<string, SubscribeInput>();
  for (const input of inputs) {
    if (!unique.has(input.channelId)) unique.set(input.channelId, input);
  }

  const followed = new Set(await listSubscriptionChannelIds(userId));
  const createdAt = new Date().toISOString();
  const rows = [...unique.values()]
    .filter((input) => !followed.has(input.channelId))
    .map((input) => ({
      userId,
      channelId: input.channelId,
      channelName: input.channelName,
      channelThumbnail: input.channelThumbnail ?? null,
      createdAt,
    }));

  if (rows.length === 0) return { imported: 0, skipped: unique.size };

  const inserted = await db
    .insert(subscriptions)
    .values(rows)
    .onConflictDoNothing()
    .returning({ id: subscriptions.id });

  return { imported: inserted.length, skipped: unique.size - inserted.length };
}

export async function removeSubscription(userId: number, channelId: string): Promise<boolean> {
  const [row] = await db
    .delete(subscriptions)
    .where(and(eq(subscriptions.userId, userId), eq(subscriptions.channelId, channelId)))
    .returning({ id: subscriptions.id });

  return Boolean(row);
}
