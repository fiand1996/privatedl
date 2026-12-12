CREATE TABLE `user_credentials` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`name` text NOT NULL,
	`domains_json` text NOT NULL,
	`method` text NOT NULL,
	`extractor` text,
	`encrypted_payload` text NOT NULL,
	`configured_fields_json` text NOT NULL,
	`enabled` integer DEFAULT true NOT NULL,
	`last_used_at` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `user_credentials_user_enabled_idx` ON `user_credentials` (`user_id`,`enabled`);--> statement-breakpoint
CREATE INDEX `user_credentials_user_created_idx` ON `user_credentials` (`user_id`,`created_at`);