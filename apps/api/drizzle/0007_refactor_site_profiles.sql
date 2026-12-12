CREATE TABLE `site_profiles` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`name` text NOT NULL,
	`domains_json` text NOT NULL,
	`default_engine` text DEFAULT 'auto' NOT NULL,
	`auth_method` text DEFAULT 'none' NOT NULL,
	`extractor` text,
	`options_json` text DEFAULT '{}' NOT NULL,
	`encrypted_payload` text,
	`configured_auth_fields_json` text DEFAULT '[]' NOT NULL,
	`enabled` integer DEFAULT true NOT NULL,
	`last_used_at` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);--> statement-breakpoint
INSERT INTO `site_profiles` (
	`id`,
	`user_id`,
	`name`,
	`domains_json`,
	`default_engine`,
	`auth_method`,
	`extractor`,
	`options_json`,
	`encrypted_payload`,
	`configured_auth_fields_json`,
	`enabled`,
	`last_used_at`,
	`created_at`,
	`updated_at`
)
SELECT
	`id`,
	`user_id`,
	`name`,
	`domains_json`,
	'auto',
	`method`,
	`extractor`,
	json_object('browserProfile', COALESCE(`browser_profile`, 'auto')),
	`encrypted_payload`,
	`configured_fields_json`,
	`enabled`,
	`last_used_at`,
	`created_at`,
	`updated_at`
FROM `user_credentials`;--> statement-breakpoint
CREATE INDEX `site_profiles_user_enabled_idx` ON `site_profiles` (`user_id`,`enabled`);--> statement-breakpoint
CREATE INDEX `site_profiles_user_created_idx` ON `site_profiles` (`user_id`,`created_at`);--> statement-breakpoint
DROP TABLE `user_credentials`;--> statement-breakpoint
ALTER TABLE `download_jobs` DROP COLUMN `browser_profile`;--> statement-breakpoint
ALTER TABLE `download_watches` DROP COLUMN `browser_profile`;
