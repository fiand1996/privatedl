CREATE TABLE `download_archive_entries` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`engine` text NOT NULL,
	`archive_key` text NOT NULL,
	`rel_path` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `download_archive_user_engine_key_path_uidx` ON `download_archive_entries` (`user_id`,`engine`,`archive_key`,`rel_path`);--> statement-breakpoint
CREATE INDEX `download_archive_user_path_idx` ON `download_archive_entries` (`user_id`,`rel_path`);--> statement-breakpoint
CREATE INDEX `download_archive_user_engine_idx` ON `download_archive_entries` (`user_id`,`engine`);