CREATE TABLE `watch_history` (
	`user_id` integer NOT NULL,
	`video_id` text NOT NULL,
	`watched_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`payload` text NOT NULL,
	PRIMARY KEY(`user_id`, `video_id`),
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `watch_history_user_watched_at_index` ON `watch_history` (`user_id`,`watched_at`);
