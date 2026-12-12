CREATE TABLE `download_watches` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`name` text NOT NULL,
	`url` text NOT NULL,
	`engine` text DEFAULT 'auto' NOT NULL,
	`target_sub_path` text DEFAULT '' NOT NULL,
	`interval_minutes` integer DEFAULT 360 NOT NULL,
	`enabled` integer DEFAULT true NOT NULL,
	`last_run_at` integer,
	`next_run_at` integer,
	`last_job_id` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `download_watches_user_enabled_idx` ON `download_watches` (`user_id`,`enabled`);--> statement-breakpoint
CREATE INDEX `download_watches_due_idx` ON `download_watches` (`enabled`,`next_run_at`);