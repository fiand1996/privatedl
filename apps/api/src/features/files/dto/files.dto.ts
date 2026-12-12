import { z } from "zod";
import { FileSortOption, MoveConflictStrategy } from "@repo/contracts";

export const FileBrowseQuerySchema = z.object({
  path: z.string().max(1024).optional().default(""),
  sort: z.nativeEnum(FileSortOption).optional().default(FileSortOption.NAME_ASC),
  q: z.string().max(255).optional(),
});
export type FileBrowseQueryInput = z.infer<typeof FileBrowseQuerySchema>;

export const FileDownloadQuerySchema = z.object({
  path: z.string().min(1).max(1024),
  inline: z
    .union([z.boolean(), z.string()])
    .optional()
    .transform((v) => v === true || v === "1" || v === "true"),
});
export type FileDownloadQueryInput = z.infer<typeof FileDownloadQuerySchema>;

export const FileThumbnailQuerySchema = z.object({
  path: z.string().min(1).max(1024),
  size: z.coerce.number().int().min(64).max(640).optional().default(320),
});
export type FileThumbnailQueryInput = z.infer<typeof FileThumbnailQuerySchema>;

export const CreateDirectorySchema = z.object({
  parentPath: z.string().max(1024).optional().default(""),
  name: z
    .string()
    .trim()
    .min(1, "Folder name is required")
    .max(255, "Folder name is too long"),
});
export type CreateDirectoryDto = z.infer<typeof CreateDirectorySchema>;

export const RenameFileEntrySchema = z.object({
  path: z.string().min(1).max(1024),
  newName: z
    .string()
    .trim()
    .min(1, "New name is required")
    .max(255, "Name is too long"),
});
export type RenameFileEntryDto = z.infer<typeof RenameFileEntrySchema>;

export const BatchFileEntriesTransferSchema = z.object({
  paths: z.array(z.string().min(1).max(1024)).min(1).max(500),
  targetPath: z.string().max(1024).default(""),
  conflictStrategy: z
    .nativeEnum(MoveConflictStrategy)
    .optional()
    .default(MoveConflictStrategy.RENAME),
});
export type BatchFileEntriesTransferDto = z.infer<
  typeof BatchFileEntriesTransferSchema
>;

export const BatchFileEntriesDeleteSchema = z.object({
  paths: z.array(z.string().min(1).max(1024)).min(1).max(500),
});
export type BatchFileEntriesDeleteDto = z.infer<
  typeof BatchFileEntriesDeleteSchema
>;

export const BatchFileEntriesZipSchema = z.object({
  paths: z.array(z.string().min(1).max(1024)).min(1).max(500),
  archiveName: z.string().trim().min(1).max(120).optional(),
});
export type BatchFileEntriesZipDto = z.infer<typeof BatchFileEntriesZipSchema>;
