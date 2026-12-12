PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_proxies` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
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
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);--> statement-breakpoint
INSERT INTO `__new_proxies`(
	"id",
	"user_id",
	"name",
	"url",
	"enabled",
	"status",
	"last_exit_ip",
	"last_latency_ms",
	"last_error",
	"last_checked_at",
	"last_used_at",
	"consecutive_failures",
	"cooldown_until",
	"created_at",
	"updated_at"
)
SELECT
	"id",
	(SELECT "id" FROM `users` ORDER BY "created_at" ASC LIMIT 1),
	"name",
	"url",
	"enabled",
	"status",
	"last_exit_ip",
	"last_latency_ms",
	"last_error",
	"last_checked_at",
	"last_used_at",
	"consecutive_failures",
	"cooldown_until",
	"created_at",
	"updated_at"
FROM `proxies`
WHERE EXISTS (SELECT 1 FROM `users`);--> statement-breakpoint
DROP TABLE `proxies`;--> statement-breakpoint
ALTER TABLE `__new_proxies` RENAME TO `proxies`;--> statement-breakpoint
CREATE UNIQUE INDEX `proxies_user_url_uidx` ON `proxies` (`user_id`,`url`);--> statement-breakpoint
CREATE INDEX `proxies_user_enabled_idx` ON `proxies` (`user_id`,`enabled`);--> statement-breakpoint
CREATE INDEX `proxies_status_idx` ON `proxies` (`status`);--> statement-breakpoint
CREATE TABLE `__new_proxy_config` (
	`user_id` text PRIMARY KEY NOT NULL,
	`enabled` integer DEFAULT false NOT NULL,
	`rotation_strategy` text DEFAULT 'round_robin' NOT NULL,
	`cooldown_minutes` integer DEFAULT 5 NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);--> statement-breakpoint
INSERT INTO `__new_proxy_config`(
	"user_id",
	"enabled",
	"rotation_strategy",
	"cooldown_minutes",
	"updated_at"
)
SELECT
	(SELECT "id" FROM `users` ORDER BY "created_at" ASC LIMIT 1),
	"enabled",
	"rotation_strategy",
	"cooldown_minutes",
	"updated_at"
FROM `proxy_config`
WHERE EXISTS (SELECT 1 FROM `users`)
LIMIT 1;--> statement-breakpoint
DROP TABLE `proxy_config`;--> statement-breakpoint
ALTER TABLE `__new_proxy_config` RENAME TO `proxy_config`;--> statement-breakpoint
PRAGMA foreign_keys=ON;
