CREATE TABLE `video_views` (
	`video_id` text PRIMARY KEY NOT NULL,
	`views` integer DEFAULT 0 NOT NULL,
	`last_viewed_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`payload` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `video_views_views_index` ON `video_views` (`views`);
