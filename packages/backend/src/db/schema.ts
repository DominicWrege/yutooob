import { sql } from "drizzle-orm";
import { index, integer, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";

const isoNow = sql`(strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))`;

/**
 * Users are identified by their OIDC identity: the `(issuer, subject)` pair is
 * the stable key. Profile fields are mirrored from the ID token/userinfo claims
 * so the app can render a name and later attach subscriptions to a row.
 */
export const users = sqliteTable(
  "users",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    issuer: text("issuer").notNull(),
    subject: text("subject").notNull(),
    email: text("email"),
    username: text("username").notNull(),
    name: text("name"),
    groups: text("groups"),
    createdAt: text("created_at").notNull().default(isoNow),
    updatedAt: text("updated_at").notNull().default(isoNow),
    lastLoginAt: text("last_login_at"),
  },
  (table) => [uniqueIndex("users_issuer_subject_unique").on(table.issuer, table.subject)],
);

export type UserRow = typeof users.$inferSelect;
export type NewUser = typeof users.$inferInsert;

/**
 * A user's subscription to a YouTube channel. The channel name and thumbnail
 * are snapshotted at subscribe time so the subscriptions list renders without
 * a YouTube round trip; they are refreshed when the channel endpoint is hit.
 */
export const subscriptions = sqliteTable(
  "subscriptions",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    userId: integer("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    channelId: text("channel_id").notNull(),
    channelName: text("channel_name").notNull(),
    channelThumbnail: text("channel_thumbnail"),
    createdAt: text("created_at").notNull().default(isoNow),
  },
  (table) => [
    uniqueIndex("subscriptions_user_channel_unique").on(table.userId, table.channelId),
    index("subscriptions_user_id_index").on(table.userId),
  ],
);

export type SubscriptionRow = typeof subscriptions.$inferSelect;
export type NewSubscription = typeof subscriptions.$inferInsert;

/**
 * SponsorBlock segments for one video, shared by every viewer and kept across
 * restarts. `segments` holds the normalised JSON array; `[]` is a cached "this
 * video has none", so a re-watch does not ask upstream again. `fetchedAt` is the
 * last time upstream *confirmed* the row, so a `304` revalidation refreshes it
 * just like a `200`; `etag` is the validator for the next conditional request.
 */
export const sponsorSegments = sqliteTable("sponsor_segments", {
  videoId: text("video_id").primaryKey(),
  segments: text("segments").notNull(),
  etag: text("etag"),
  fetchedAt: text("fetched_at").notNull().default(isoNow),
});

export type SponsorSegmentsRow = typeof sponsorSegments.$inferSelect;
export type NewSponsorSegments = typeof sponsorSegments.$inferInsert;

/**
 * Per-user preferences, stored as one validated JSON document. A JSON column
 * rather than a column per switch: the settings are read as a whole, and a new
 * preference should not need a migration.
 */
export const userSettings = sqliteTable("user_settings", {
  userId: integer("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  settings: text("settings").notNull(),
  updatedAt: text("updated_at").notNull().default(isoNow),
});

export type UserSettingsRow = typeof userSettings.$inferSelect;
export type NewUserSettings = typeof userSettings.$inferInsert;
