import { z } from "zod";
import { DownloadEngine, DownloadStatus } from "@repo/contracts";

export const EnqueueDownloadsSchema = z.object({
  urls: z
    .array(
      z
        .string()
        .trim()
        .url("Each entry must be a valid http(s) URL")
        .refine((u) => /^https?:\/\//i.test(u), "Only http/https URLs are supported"),
    )
    .min(1, "Provide at least one URL")
    .max(100, "Maximum 100 URLs per batch"),
  engine: z.nativeEnum(DownloadEngine).optional().default(DownloadEngine.AUTO),
  targetSubPath: z.string().max(512).optional().default(""),
});
export type EnqueueDownloadsDto = z.infer<typeof EnqueueDownloadsSchema>;

export const QueryDownloadsSchema = z.object({
  page: z.coerce.number().int().min(1).optional().default(1),
  limit: z.coerce.number().int().min(1).max(100).optional().default(25),
  status: z.nativeEnum(DownloadStatus).optional(),
  engine: z.nativeEnum(DownloadEngine).optional(),
});
export type QueryDownloadsDto = z.infer<typeof QueryDownloadsSchema>;
