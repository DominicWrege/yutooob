import { sql } from "drizzle-orm";
import {
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";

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
 * A channel's recent uploads, shared by every subscriber and kept across
 * restarts. The subscription feed merges these rows with SQL, so a page load is
 * one indexed query instead of a YouTube request per subscribed channel.
 *
 * `channel_uploads` is the per-channel state (when it was confirmed upstream)
 * and `channel_videos` holds the videos themselves, one row each, so the merge
 * never has to parse a channel's whole page to find the newest few.
 */
export const channelUploads = sqliteTable("channel_uploads", {
  channelId: text("channel_id").primaryKey(),
  fetchedAt: text("fetched_at").notNull().default(isoNow),
  /** How many videos are stored for this channel; 0 means "nothing to show". */
  videoCount: integer("video_count").notNull().default(0),
  /** Set when the last fetch failed, so a broken channel is not retried every load. */
  error: text("error"),
});

export const channelVideos = sqliteTable(
  "channel_videos",
  {
    channelId: text("channel_id").notNull(),
    videoId: text("video_id").notNull(),
    /** ISO timestamp, or null when the listing did not say how old it is. */
    publishedAt: text("published_at"),
    /** The normalised video, ready to hand back to the client. */
    payload: text("payload").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.channelId, table.videoId] }),
    index("channel_videos_published_at_index").on(table.publishedAt),
  ],
);

export type ChannelUploadsRow = typeof channelUploads.$inferSelect;
export type NewChannelUploads = typeof channelUploads.$inferInsert;
export type ChannelVideoRow = typeof channelVideos.$inferSelect;
export type NewChannelVideo = typeof channelVideos.$inferInsert;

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

/**
 * How far each viewer got in a video, one row per (user, video). The row is
 * deleted when playback reaches the end, so a finished video starts from the
 * beginning next time; because it hangs off the account, a position survives a
 * reload, another device and the container restarting.
 */
export const watchProgress = sqliteTable(
  "watch_progress",
  {
    userId: integer("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    videoId: text("video_id").notNull(),
    positionSeconds: integer("position_seconds").notNull(),
    durationSeconds: integer("duration_seconds").notNull(),
    updatedAt: text("updated_at").notNull().default(isoNow),
  },
  (table) => [primaryKey({ columns: [table.userId, table.videoId] })],
);

export type WatchProgressRow = typeof watchProgress.$inferSelect;
export type NewWatchProgress = typeof watchProgress.$inferInsert;

/**
 * A user's watch history. Unlike watch_progress, this keeps a row after the
 * video is finished: the pair is unique, so rewatching updates `watched_at`
 * instead of adding another copy. The normalised video is snapshotted so the
 * history page does not need a YouTube request per card.
 */
export const watchHistory = sqliteTable(
  "watch_history",
  {
    userId: integer("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    videoId: text("video_id").notNull(),
    watchedAt: text("watched_at").notNull().default(isoNow),
    payload: text("payload").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.videoId] }),
    index("watch_history_user_watched_at_index").on(table.userId, table.watchedAt),
  ],
);

export type WatchHistoryRow = typeof watchHistory.$inferSelect;
export type NewWatchHistory = typeof watchHistory.$inferInsert;

/**
 * Instance-local popularity: how often a video was opened here, shared by every
 * viewer. The normalised video is snapshotted so the landing page does not need
 * a YouTube request for every card.
 */
export const videoViews = sqliteTable(
  "video_views",
  {
    videoId: text("video_id").primaryKey(),
    views: integer("views").notNull().default(0),
    lastViewedAt: text("last_viewed_at").notNull().default(isoNow),
    payload: text("payload").notNull(),
  },
  (table) => [index("video_views_views_index").on(table.views)],
);

export type VideoViewRow = typeof videoViews.$inferSelect;
export type NewVideoView = typeof videoViews.$inferInsert;
