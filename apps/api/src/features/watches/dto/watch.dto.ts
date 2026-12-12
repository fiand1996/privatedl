import { z } from "zod";
import { DOWNLOAD_ENGINES, DownloadEngine } from "@repo/contracts";

const httpUrlSchema = z
  .string()
  .trim()
  .url("Valid URL is required")
  .refine(
    (val) => val.startsWith("http://") || val.startsWith("https://"),
    "Only http:// and https:// URLs are supported",
  );

export const CreateDownloadWatchSchema = z.object({
  name: z.string().trim().min(1, "Name is required").max(120),
  url: httpUrlSchema,
  engine: z.enum(DOWNLOAD_ENGINES).optional().default(DownloadEngine.AUTO),
  targetSubPath: z.string().trim().max(500).optional().default(""),
  intervalMinutes: z.coerce
    .number()
    .int()
    .min(60, "Minimum interval is 60 minutes")
    .max(10080, "Maximum interval is 7 days (10080 minutes)")
    .optional()
    .default(360),
  enabled: z.boolean().optional().default(true),
});

export const UpdateDownloadWatchSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  url: httpUrlSchema.optional(),
  engine: z.enum(DOWNLOAD_ENGINES).optional(),
  targetSubPath: z.string().trim().max(500).optional(),
  intervalMinutes: z.coerce
    .number()
    .int()
    .min(60, "Minimum interval is 60 minutes")
    .max(10080, "Maximum interval is 7 days (10080 minutes)")
    .optional(),
  enabled: z.boolean().optional(),
});

export type CreateDownloadWatchDto = z.infer<typeof CreateDownloadWatchSchema>;
export type UpdateDownloadWatchDto = z.infer<typeof UpdateDownloadWatchSchema>;
