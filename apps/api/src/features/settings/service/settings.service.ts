import { db } from "../../../common/db/index.js";
import { settings } from "../schema/settings.schema.js";
import {
  ThemeMode,
  type AppSettings,
  type UpdateSettingsInput,
} from "@repo/contracts";

const DEFAULT_SETTINGS: AppSettings = {
  appName: "PrivateDL",
  allowRegistration: true,
  themePreference: ThemeMode.DARK,
  accentColor: "#3b82f6",
  downloadConcurrency: 2,
  maxRetriesPerJob: 3,
  checkUpdatesEnabled: false,
};

function parseClampedInt(
  raw: string | undefined,
  fallback: number,
  min: number,
  max: number,
): number {
  if (raw === undefined) return fallback;
  const num = Number(raw);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, Math.floor(num)));
}

export class SettingsService {
  static async getSettings(): Promise<AppSettings> {
    const records = db.select().from(settings).all();
    const map = new Map(records.map((r) => [r.key, r.value]));

    return {
      appName: map.get("appName") ?? DEFAULT_SETTINGS.appName,
      allowRegistration: map.has("allowRegistration")
        ? map.get("allowRegistration") === "true"
        : DEFAULT_SETTINGS.allowRegistration,
      themePreference:
        (map.get("themePreference") as AppSettings["themePreference"]) ??
        DEFAULT_SETTINGS.themePreference,
      accentColor: map.get("accentColor") ?? DEFAULT_SETTINGS.accentColor,
      downloadConcurrency: parseClampedInt(
        map.get("downloadConcurrency"),
        DEFAULT_SETTINGS.downloadConcurrency,
        1,
        16,
      ),
      maxRetriesPerJob: parseClampedInt(
        map.get("maxRetriesPerJob"),
        DEFAULT_SETTINGS.maxRetriesPerJob,
        0,
        10,
      ),
      checkUpdatesEnabled: map.has("checkUpdatesEnabled")
        ? map.get("checkUpdatesEnabled") === "true"
        : DEFAULT_SETTINGS.checkUpdatesEnabled,
    };
  }

  static async updateSettings(
    input: UpdateSettingsInput,
  ): Promise<AppSettings> {
    const now = new Date();

    const upsert = (key: string, val: string) => {
      db.insert(settings)
        .values({ key, value: val, updatedAt: now })
        .onConflictDoUpdate({
          target: settings.key,
          set: { value: val, updatedAt: now },
        })
        .run();
    };

    if (input.appName !== undefined) upsert("appName", input.appName);
    if (input.allowRegistration !== undefined)
      upsert("allowRegistration", String(input.allowRegistration));
    if (input.themePreference !== undefined)
      upsert("themePreference", input.themePreference);
    if (input.accentColor !== undefined)
      upsert("accentColor", input.accentColor);
    if (input.downloadConcurrency !== undefined) {
      const clamped = Math.max(
        1,
        Math.min(16, Math.floor(input.downloadConcurrency)),
      );
      upsert("downloadConcurrency", String(clamped));
      const { setDownloadWorkerConcurrency } =
        await import("../../downloads/workers/download.worker.js");
      setDownloadWorkerConcurrency(clamped);
    }
    if (input.maxRetriesPerJob !== undefined) {
      upsert(
        "maxRetriesPerJob",
        String(Math.max(0, Math.min(10, Math.floor(input.maxRetriesPerJob)))),
      );
    }
    if (input.checkUpdatesEnabled !== undefined)
      upsert("checkUpdatesEnabled", String(input.checkUpdatesEnabled));

    return this.getSettings();
  }
}
