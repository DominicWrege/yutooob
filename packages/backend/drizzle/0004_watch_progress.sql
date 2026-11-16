CREATE TABLE `watch_progress` (
	`user_id` integer NOT NULL,
	`video_id` text NOT NULL,
	`position_seconds` integer NOT NULL,
	`duration_seconds` integer NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	PRIMARY KEY(`user_id`, `video_id`),
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
