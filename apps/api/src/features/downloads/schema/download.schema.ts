import {
  index,
  integer,
  real,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";
import {
  DOWNLOAD_ENGINES,
  DOWNLOAD_STATUSES,
  DownloadEngine,
  DownloadStatus,
} from "@repo/contracts";
import { users } from "../../auth/schema/auth.schema.js";

export const downloadJobs = sqliteTable(
  "download_jobs",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    url: text("url").notNull(),
    engine: text("engine", { enum: DOWNLOAD_ENGINES })
      .notNull()
      .default(DownloadEngine.AUTO),
    status: text("status", { enum: DOWNLOAD_STATUSES })
      .notNull()
      .default(DownloadStatus.QUEUED),
    title: text("title"),
    targetSubPath: text("target_sub_path").notNull().default(""),
    outputPath: text("output_path"),
    progressPercent: real("progress_percent"),
    downloadedItems: integer("downloaded_items").notNull().default(0),
    totalItems: integer("total_items"),
    errorMessage: text("error_message"),
    createdAt: integer("created_at", { mode: "timestamp" })
      .notNull()
      .$defaultFn(() => new Date()),
    updatedAt: integer("updated_at", { mode: "timestamp" })
      .notNull()
      .$defaultFn(() => new Date()),
    completedAt: integer("completed_at", { mode: "timestamp" }),
  },
  (table) => [
    index("download_jobs_user_status_idx").on(table.userId, table.status),
    index("download_jobs_user_created_idx").on(table.userId, table.createdAt),
  ],
);

export const downloadArchiveEntries = sqliteTable(
  "download_archive_entries",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    engine: text("engine", { enum: DOWNLOAD_ENGINES }).notNull(),
    archiveKey: text("archive_key").notNull(),
    relPath: text("rel_path").notNull(),
    createdAt: integer("created_at", { mode: "timestamp" })
      .notNull()
      .$defaultFn(() => new Date()),
    updatedAt: integer("updated_at", { mode: "timestamp" })
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (table) => [
    uniqueIndex("download_archive_user_engine_key_path_uidx").on(
      table.userId,
      table.engine,
      table.archiveKey,
      table.relPath,
    ),
    index("download_archive_user_path_idx").on(table.userId, table.relPath),
    index("download_archive_user_engine_idx").on(table.userId, table.engine),
  ],
);

export type DownloadJobRow = typeof downloadJobs.$inferSelect;
export type NewDownloadJobRow = typeof downloadJobs.$inferInsert;
export type DownloadArchiveEntryRow = typeof downloadArchiveEntries.$inferSelect;
export type NewDownloadArchiveEntryRow =
  typeof downloadArchiveEntries.$inferInsert;
