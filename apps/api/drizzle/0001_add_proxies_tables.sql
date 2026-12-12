CREATE TABLE `proxies` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text,
	`url` text NOT NULL,
	`enabled` integer DEFAULT true NOT NULL,
	`status` text DEFAULT 'unknown' NOT NULL,
	`last_exit_ip` text,
	`last_latency_ms` integer,
	`last_error` text,
	`last_checked_at` integer,
	`last_used_at` integer,
	`consecutive_failures` integer DEFAULT 0 NOT NULL,
	`cooldown_until` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `proxies_url_unique` ON `proxies` (`url`);--> statement-breakpoint
CREATE INDEX `proxies_enabled_idx` ON `proxies` (`enabled`);--> statement-breakpoint
CREATE INDEX `proxies_status_idx` ON `proxies` (`status`);--> statement-breakpoint
CREATE TABLE `proxy_config` (
	`id` text PRIMARY KEY NOT NULL,
	`enabled` integer DEFAULT false NOT NULL,
	`rotation_strategy` text DEFAULT 'round_robin' NOT NULL,
	`cooldown_minutes` integer DEFAULT 5 NOT NULL,
	`updated_at` integer NOT NULL
);
