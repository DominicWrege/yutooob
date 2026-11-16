CREATE TABLE `channel_uploads` (
	`channel_id` text PRIMARY KEY NOT NULL,
	`fetched_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`video_count` integer DEFAULT 0 NOT NULL,
	`error` text
);
--> statement-breakpoint
CREATE TABLE `channel_videos` (
	`channel_id` text NOT NULL,
	`video_id` text NOT NULL,
	`published_at` text,
	`payload` text NOT NULL,
	PRIMARY KEY(`channel_id`, `video_id`)
);
--> statement-breakpoint
CREATE INDEX `channel_videos_published_at_index` ON `channel_videos` (`published_at`);
