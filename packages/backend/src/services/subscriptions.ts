import { and, desc, eq } from "drizzle-orm";
import { db } from "../db/index.js";
import { subscriptions, type SubscriptionRow } from "../db/schema.js";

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
    channelName: row.channelName,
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

export async function removeSubscription(userId: number, channelId: string): Promise<boolean> {
  const [row] = await db
    .delete(subscriptions)
    .where(and(eq(subscriptions.userId, userId), eq(subscriptions.channelId, channelId)))
    .returning({ id: subscriptions.id });

  return Boolean(row);
}
