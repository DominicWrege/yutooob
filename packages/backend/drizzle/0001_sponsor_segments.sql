CREATE TABLE `sponsor_segments` (
	`video_id` text PRIMARY KEY NOT NULL,
	`segments` text NOT NULL,
	`etag` text,
	`fetched_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL
);
