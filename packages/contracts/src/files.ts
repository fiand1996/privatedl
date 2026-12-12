import type {
  FileCategory,
  FileEntryKind,
  FileSortOption,
  MoveConflictStrategy,
} from "./enums.js";

// ==========================================
// File Manager DTOs (User Static Download Dir)
// ==========================================

export interface FileBreadcrumb {
  name: string;
  path: string; // "" for root, or POSIX relative path like "youtube/2026"
}

export interface FileEntry {
  name: string;
  path: string; // POSIX relative path inside user's download root
  kind: FileEntryKind;
  sizeBytes: number;
  modifiedAt: string;
  extension: string | null;
  mimeType: string | null;
  category: FileCategory | null;
  childCount?: number; // direct child count for directories
}

export interface FileBrowseQuery {
  path?: string;
  sort?: FileSortOption;
  q?: string;
}

export interface FileBrowseResponse {
  currentPath: string;
  parentPath: string | null;
  breadcrumbs: FileBreadcrumb[];
  directories: FileEntry[];
  files: FileEntry[];
  totalDirectories: number;
  totalFiles: number;
  totalSizeBytes: number;
}

export interface CreateDirectoryInput {
  parentPath?: string;
  name: string;
}

export interface CreateDirectoryResult {
  path: string;
  name: string;
}

export interface RenameFileEntryInput {
  path: string;
  newName: string;
}

export interface RenameFileEntryResult {
  oldPath: string;
  newPath: string;
  name: string;
  kind: FileEntryKind;
}

export interface BatchFileEntriesTransferInput {
  paths: string[];
  targetPath: string; // "" for user root
  conflictStrategy?: MoveConflictStrategy;
}

export interface BatchFileEntriesTransferResult {
  movedCount: number;
  copiedCount: number;
  skippedCount: number;
  failedCount: number;
  targetPath: string;
  errors: Array<{ path: string; reason: string }>;
}

export interface BatchFileEntriesDeleteInput {
  paths: string[];
}

export interface BatchFileEntriesDeleteResult {
  deletedCount: number;
  failedCount: number;
  errors: Array<{ path: string; reason: string }>;
}

export interface BatchFileEntriesZipInput {
  paths: string[];
  archiveName?: string;
}

export interface FileCategoryStorage {
  category: FileCategory;
  bytes: number;
  fileCount: number;
}

export interface FileStorageStats {
  totalBytes: number;
  fileCount: number;
  folderCount: number;
  byCategory: FileCategoryStorage[];
}
