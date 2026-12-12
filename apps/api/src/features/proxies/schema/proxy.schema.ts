import {
  index,
  integer,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";
import {
  PROXY_HEALTH_STATUSES,
  PROXY_ROTATION_STRATEGIES,
  ProxyHealthStatus,
  ProxyRotationStrategy,
} from "@repo/contracts";
import { users } from "../../auth/schema/auth.schema.js";

export const proxies = sqliteTable(
  "proxies",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    name: text("name"),
    url: text("url").notNull(),
    enabled: integer("enabled", { mode: "boolean" }).notNull().default(true),
    status: text("status", { enum: PROXY_HEALTH_STATUSES })
      .notNull()
      .default(ProxyHealthStatus.UNKNOWN),
    lastExitIp: text("last_exit_ip"),
    lastLatencyMs: integer("last_latency_ms"),
    lastError: text("last_error"),
    lastCheckedAt: integer("last_checked_at", { mode: "timestamp" }),
    lastUsedAt: integer("last_used_at", { mode: "timestamp" }),
    consecutiveFailures: integer("consecutive_failures").notNull().default(0),
    cooldownUntil: integer("cooldown_until", { mode: "timestamp" }),
    createdAt: integer("created_at", { mode: "timestamp" })
      .notNull()
      .$defaultFn(() => new Date()),
    updatedAt: integer("updated_at", { mode: "timestamp" })
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (table) => [
    uniqueIndex("proxies_user_url_uidx").on(table.userId, table.url),
    index("proxies_user_enabled_idx").on(table.userId, table.enabled),
    index("proxies_status_idx").on(table.status),
  ],
);

export const proxyConfig = sqliteTable("proxy_config", {
  userId: text("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  enabled: integer("enabled", { mode: "boolean" }).notNull().default(false),
  rotationStrategy: text("rotation_strategy", {
    enum: PROXY_ROTATION_STRATEGIES,
  })
    .notNull()
    .default(ProxyRotationStrategy.ROUND_ROBIN),
  cooldownMinutes: integer("cooldown_minutes").notNull().default(5),
  updatedAt: integer("updated_at", { mode: "timestamp" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export type ProxyRow = typeof proxies.$inferSelect;
export type NewProxyRow = typeof proxies.$inferInsert;
export type ProxyConfigRow = typeof proxyConfig.$inferSelect;
