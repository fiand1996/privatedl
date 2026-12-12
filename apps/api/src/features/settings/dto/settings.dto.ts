import { z } from "zod";
import { ThemeMode } from "@repo/contracts";

export const UpdateSettingsSchema = z.object({
  appName: z.string().min(1).max(50).optional(),
  allowRegistration: z.boolean().optional(),
  themePreference: z.nativeEnum(ThemeMode).optional(),
  accentColor: z.string().regex(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i).optional(),
  downloadConcurrency: z.number().int().min(1).max(16).optional(),
  maxRetriesPerJob: z.number().int().min(0).max(10).optional(),
  checkUpdatesEnabled: z.boolean().optional(),
});
export type UpdateSettingsInput = z.infer<typeof UpdateSettingsSchema>;
