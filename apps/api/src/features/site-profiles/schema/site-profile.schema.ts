import { index, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";
import {
  DOWNLOAD_ENGINES,
  DownloadEngine,
  SITE_AUTH_METHODS,
  SiteAuthMethod,
} from "@repo/contracts";
import { users } from "../../auth/schema/auth.schema.js";

export const siteProfiles = sqliteTable(
  "site_profiles",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    domainsJson: text("domains_json").notNull(),
    defaultEngine: text("default_engine", { enum: DOWNLOAD_ENGINES })
      .notNull()
      .default(DownloadEngine.AUTO),
    authMethod: text("auth_method", { enum: SITE_AUTH_METHODS })
      .notNull()
      .default(SiteAuthMethod.NONE),
    extractor: text("extractor"),
    optionsJson: text("options_json").notNull().default("{}"),
    encryptedPayload: text("encrypted_payload"),
    configuredAuthFieldsJson: text("configured_auth_fields_json")
      .notNull()
      .default("[]"),
    enabled: integer("enabled", { mode: "boolean" }).notNull().default(true),
    lastUsedAt: integer("last_used_at", { mode: "timestamp" }),
    createdAt: integer("created_at", { mode: "timestamp" })
      .notNull()
      .$defaultFn(() => new Date()),
    updatedAt: integer("updated_at", { mode: "timestamp" })
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (table) => [
    index("site_profiles_user_enabled_idx").on(table.userId, table.enabled),
    index("site_profiles_user_created_idx").on(table.userId, table.createdAt),
  ],
);

export type SiteProfileRow = typeof siteProfiles.$inferSelect;
export type NewSiteProfileRow = typeof siteProfiles.$inferInsert;
