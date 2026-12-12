ALTER TABLE `download_jobs` ADD `browser_profile` text DEFAULT 'auto' NOT NULL;--> statement-breakpoint
ALTER TABLE `user_credentials` ADD `browser_profile` text DEFAULT 'auto' NOT NULL;--> statement-breakpoint
ALTER TABLE `download_watches` ADD `browser_profile` text DEFAULT 'auto' NOT NULL;