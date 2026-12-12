import { index, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { DOWNLOAD_ENGINES, DownloadEngine } from "@repo/contracts";
import { users } from "../../auth/schema/auth.schema.js";

export const downloadWatches = sqliteTable(
  "download_watches",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    url: text("url").notNull(),
    engine: text("engine", { enum: DOWNLOAD_ENGINES })
      .notNull()
      .default(DownloadEngine.AUTO),
    targetSubPath: text("target_sub_path").notNull().default(""),
    intervalMinutes: integer("interval_minutes").notNull().default(360),
    enabled: integer("enabled", { mode: "boolean" }).notNull().default(true),
    lastRunAt: integer("last_run_at", { mode: "timestamp" }),
    nextRunAt: integer("next_run_at", { mode: "timestamp" }),
    lastJobId: text("last_job_id"),
    createdAt: integer("created_at", { mode: "timestamp" })
      .notNull()
      .$defaultFn(() => new Date()),
    updatedAt: integer("updated_at", { mode: "timestamp" })
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (table) => [
    index("download_watches_user_enabled_idx").on(table.userId, table.enabled),
    index("download_watches_due_idx").on(table.enabled, table.nextRunAt),
  ],
);

export type DownloadWatchRow = typeof downloadWatches.$inferSelect;
