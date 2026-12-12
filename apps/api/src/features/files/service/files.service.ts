import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import {
  FileCategory,
  FileEntryKind,
  FileSortOption,
  MoveConflictStrategy,
  SseEventType,
  type BatchFileEntriesDeleteResult,
  type BatchFileEntriesTransferResult,
  type CreateDirectoryResult,
  type FileBreadcrumb,
  type FileBrowseResponse,
  type FileEntry,
  type RenameFileEntryResult,
} from "@repo/contracts";
import { resolveDownloadsRootDir } from "../../../common/config/index.js";
import {
  BadRequestError,
  ConflictError,
  NotFoundError,
} from "../../../common/errors/index.js";
import { sseManager } from "../../../common/sse/sse-manager.js";
import { DownloadArchiveService } from "../../downloads/service/download-archive.service.js";

// eslint-disable-next-line no-control-regex
const INVALID_NAME_CHARS = /[<>:"/\\|?*\u0000-\u001F]/;

const MIME_BY_EXT: Record<string, string> = {
  // Video
  ".mp4": "video/mp4",
  ".mkv": "video/x-matroska",
  ".webm": "video/webm",
  ".mov": "video/quicktime",
  ".avi": "video/x-msvideo",
  ".flv": "video/x-flv",
  ".m4v": "video/x-m4v",
  ".ts": "video/mp2t",
  // Image
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".avif": "image/avif",
  ".bmp": "image/bmp",
  ".svg": "image/svg+xml",
  // Audio
  ".mp3": "audio/mpeg",
  ".m4a": "audio/mp4",
  ".opus": "audio/opus",
  ".ogg": "audio/ogg",
  ".flac": "audio/flac",
  ".wav": "audio/wav",
  ".aac": "audio/aac",
  // Archive / Manga
  ".zip": "application/zip",
  ".cbz": "application/vnd.comicbook+zip",
  ".cbr": "application/vnd.comicbook-rar",
  ".rar": "application/vnd.rar",
  ".7z": "application/x-7z-compressed",
  ".tar": "application/x-tar",
  ".gz": "application/gzip",
  // Document / Subtitles / Metadata
  ".pdf": "application/pdf",
  ".txt": "text/plain; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".srt": "application/x-subrip",
  ".vtt": "text/vtt; charset=utf-8",
  ".ass": "text/plain; charset=utf-8",
  ".nfo": "text/plain; charset=utf-8",
  ".md": "text/markdown; charset=utf-8",
};

const VIDEO_EXTS = new Set([".mp4", ".mkv", ".webm", ".mov", ".avi", ".flv", ".m4v", ".ts", ".wmv"]);
const IMAGE_EXTS = new Set([".jpg", ".jpeg", ".png", ".webp", ".gif", ".avif", ".bmp", ".svg", ".heic"]);
const AUDIO_EXTS = new Set([".mp3", ".m4a", ".opus", ".ogg", ".flac", ".wav", ".aac"]);
const ARCHIVE_EXTS = new Set([".zip", ".cbz", ".cbr", ".rar", ".7z", ".tar", ".gz", ".xz"]);
const DOC_EXTS = new Set([".pdf", ".txt", ".json", ".srt", ".vtt", ".ass", ".nfo", ".md", ".csv", ".xml"]);

export function classifyExtension(ext: string | null): {
  mimeType: string | null;
  category: FileCategory;
} {
  if (!ext) {
    return { mimeType: "application/octet-stream", category: FileCategory.OTHER };
  }
  const lower = ext.toLowerCase();
  const mimeType = MIME_BY_EXT[lower] ?? "application/octet-stream";
  if (VIDEO_EXTS.has(lower)) return { mimeType, category: FileCategory.VIDEO };
  if (IMAGE_EXTS.has(lower)) return { mimeType, category: FileCategory.IMAGE };
  if (AUDIO_EXTS.has(lower)) return { mimeType, category: FileCategory.AUDIO };
  if (ARCHIVE_EXTS.has(lower)) return { mimeType, category: FileCategory.ARCHIVE };
  if (DOC_EXTS.has(lower)) return { mimeType, category: FileCategory.DOCUMENT };
  return { mimeType, category: FileCategory.OTHER };
}

function validateEntryName(name: string): string {
  const trimmed = name.trim();
  if (!trimmed || trimmed === "." || trimmed === "..") {
    throw new BadRequestError("Invalid file or folder name");
  }
  if (INVALID_NAME_CHARS.test(trimmed)) {
    throw new BadRequestError("Name contains forbidden characters");
  }
  return trimmed;
}

function normalizeRelativePosix(rawPath: string): string {
  const cleaned = rawPath.replace(/\\/g, "/").replace(/^\/+|\/+$/g, "").trim();
  if (!cleaned) return "";
  const segments = cleaned.split("/").filter(Boolean);
  for (const seg of segments) {
    if (seg === "." || seg === "..") {
      throw new BadRequestError("Path traversal segments are not allowed");
    }
  }
  return segments.join("/");
}

async function pathExists(absPath: string): Promise<boolean> {
  try {
    await fsp.lstat(absPath);
    return true;
  } catch {
    return false;
  }
}

async function resolveUniqueDestination(
  targetDirAbs: string,
  originalName: string,
  isDirectory: boolean,
): Promise<{ destAbs: string; finalName: string }> {
  let candidateName = originalName;
  let candidateAbs = path.join(targetDirAbs, candidateName);
  if (!(await pathExists(candidateAbs))) {
    return { destAbs: candidateAbs, finalName: candidateName };
  }

  const ext = isDirectory ? "" : path.extname(originalName);
  const stem = isDirectory
    ? originalName
    : originalName.slice(0, originalName.length - ext.length);

  for (let i = 1; i <= 9999; i++) {
    candidateName = `${stem} (${i})${ext}`;
    candidateAbs = path.join(targetDirAbs, candidateName);
    if (!(await pathExists(candidateAbs))) {
      return { destAbs: candidateAbs, finalName: candidateName };
    }
  }

  throw new ConflictError(`Could not find an available name for "${originalName}"`);
}

async function moveEntryOnDisk(srcAbs: string, destAbs: string): Promise<void> {
  try {
    await fsp.rename(srcAbs, destAbs);
  } catch (err: unknown) {
    const code = (err as NodeJS.ErrnoException)?.code;
    if (code === "EXDEV") {
      await fsp.cp(srcAbs, destAbs, { recursive: true, force: false, errorOnExist: true });
      await fsp.rm(srcAbs, { recursive: true, force: true });
    } else {
      throw err;
    }
  }
}

export interface ResolvedZipEntry {
  absPath: string;
  archiveName: string;
  isDirectory: boolean;
}

export class FilesService {
  /**
   * Returns (and ensures) the static root download directory for a user:
   * `<DOWNLOADS_DIR>/<userId>/`
   */
  static ensureUserRootDir(userId: string): string {
    if (!userId || INVALID_NAME_CHARS.test(userId) || userId.includes("..")) {
      throw new BadRequestError("Invalid user identifier");
    }
    const rootAbs = path.resolve(resolveDownloadsRootDir(), userId);
    fs.mkdirSync(rootAbs, { recursive: true });
    return rootAbs;
  }

  /**
   * Safely resolves a POSIX relative path inside the user's download root.
   * Rejects any path escaping outside `<DOWNLOADS_DIR>/<userId>/`.
   */
  static resolveUserPath(
    userId: string,
    relativePath: string,
  ): { rootAbs: string; relPosix: string; absPath: string } {
    const rootAbs = this.ensureUserRootDir(userId);
    const relPosix = normalizeRelativePosix(relativePath);
    const absPath = relPosix
      ? path.resolve(rootAbs, ...relPosix.split("/"))
      : rootAbs;

    const relCheck = path.relative(rootAbs, absPath);
    if (relCheck.startsWith("..") || path.isAbsolute(relCheck)) {
      throw new BadRequestError("Access outside user download directory is forbidden");
    }

    return { rootAbs, relPosix, absPath };
  }

  private static buildBreadcrumbs(relPosix: string): FileBreadcrumb[] {
    const crumbs: FileBreadcrumb[] = [{ name: "Downloads", path: "" }];
    if (!relPosix) return crumbs;

    const parts = relPosix.split("/");
    let acc = "";
    for (const part of parts) {
      acc = acc ? `${acc}/${part}` : part;
      crumbs.push({ name: part, path: acc });
    }
    return crumbs;
  }

  private static notifyChange(userId: string, relPath?: string): void {
    sseManager.sendToUser(userId, SseEventType.FILES_CHANGED, {
      userId,
      path: relPath ?? "",
    });
  }

  static async browse(
    userId: string,
    rawPath = "",
    sort: FileSortOption = FileSortOption.NAME_ASC,
    query?: string,
  ): Promise<FileBrowseResponse> {
    const { relPosix, absPath } = this.resolveUserPath(userId, rawPath);

    let stat: fs.Stats;
    try {
      stat = await fsp.stat(absPath);
    } catch {
      throw new NotFoundError("Directory not found");
    }
    if (!stat.isDirectory()) {
      throw new BadRequestError("Requested path is not a directory");
    }

    const dirents = await fsp.readdir(absPath, { withFileTypes: true });
    const searchLower = query?.trim().toLowerCase() || "";

    const directories: FileEntry[] = [];
    const files: FileEntry[] = [];
    let totalSizeBytes = 0;

    await Promise.all(
      dirents.map(async (dirent) => {
        if (dirent.name.startsWith(".privatedl")) return; // internal archive/state dotfiles
        if (searchLower && !dirent.name.toLowerCase().includes(searchLower)) {
          return;
        }

        const entryAbs = path.join(absPath, dirent.name);
        const entryRel = relPosix ? `${relPosix}/${dirent.name}` : dirent.name;

        let entryStat: fs.Stats;
        try {
          entryStat = await fsp.stat(entryAbs);
        } catch {
          return;
        }

        if (entryStat.isDirectory()) {
          let childCount = 0;
          try {
            const children = await fsp.readdir(entryAbs);
            childCount = children.filter((n) => !n.startsWith(".privatedl")).length;
          } catch {
            // keep default 0
          }

          directories.push({
            name: dirent.name,
            path: entryRel,
            kind: FileEntryKind.DIRECTORY,
            sizeBytes: 0,
            modifiedAt: entryStat.mtime.toISOString(),
            extension: null,
            mimeType: null,
            category: null,
            childCount,
          });
        } else if (entryStat.isFile()) {
          const ext = path.extname(dirent.name) || null;
          const { mimeType, category } = classifyExtension(ext);
          totalSizeBytes += entryStat.size;

          files.push({
            name: dirent.name,
            path: entryRel,
            kind: FileEntryKind.FILE,
            sizeBytes: entryStat.size,
            modifiedAt: entryStat.mtime.toISOString(),
            extension: ext ? ext.slice(1).toLowerCase() : null,
            mimeType,
            category,
          });
        }
      }),
    );

    const compareEntries = (a: FileEntry, b: FileEntry): number => {
      switch (sort) {
        case FileSortOption.NAME_DESC:
          return b.name.localeCompare(a.name, undefined, { numeric: true, sensitivity: "base" });
        case FileSortOption.MODIFIED_DESC:
          return Date.parse(b.modifiedAt) - Date.parse(a.modifiedAt);
        case FileSortOption.MODIFIED_ASC:
          return Date.parse(a.modifiedAt) - Date.parse(b.modifiedAt);
        case FileSortOption.SIZE_DESC:
          return b.sizeBytes - a.sizeBytes || a.name.localeCompare(b.name, undefined, { numeric: true });
        case FileSortOption.SIZE_ASC:
          return a.sizeBytes - b.sizeBytes || a.name.localeCompare(b.name, undefined, { numeric: true });
        case FileSortOption.NAME_ASC:
        default:
          return a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" });
      }
    };

    directories.sort(compareEntries);
    files.sort(compareEntries);

    const parentPath = relPosix
      ? relPosix.includes("/")
        ? relPosix.slice(0, relPosix.lastIndexOf("/"))
        : ""
      : null;

    return {
      currentPath: relPosix,
      parentPath,
      breadcrumbs: this.buildBreadcrumbs(relPosix),
      directories,
      files,
      totalDirectories: directories.length,
      totalFiles: files.length,
      totalSizeBytes,
    };
  }

  static async createDirectory(
    userId: string,
    parentPath: string,
    rawName: string,
  ): Promise<CreateDirectoryResult> {
    const name = validateEntryName(rawName);
    const parent = this.resolveUserPath(userId, parentPath);

    let parentStat: fs.Stats;
    try {
      parentStat = await fsp.stat(parent.absPath);
    } catch {
      throw new NotFoundError("Parent directory not found");
    }
    if (!parentStat.isDirectory()) {
      throw new BadRequestError("Parent path is not a directory");
    }

    const relPath = parent.relPosix ? `${parent.relPosix}/${name}` : name;
    const target = this.resolveUserPath(userId, relPath);

    if (await pathExists(target.absPath)) {
      throw new ConflictError(`"${name}" already exists`);
    }

    await fsp.mkdir(target.absPath);
    this.notifyChange(userId, parent.relPosix);

    return { path: target.relPosix, name };
  }

  static async renameEntry(
    userId: string,
    rawPath: string,
    rawNewName: string,
  ): Promise<RenameFileEntryResult> {
    const newName = validateEntryName(rawNewName);
    const source = this.resolveUserPath(userId, rawPath);
    if (!source.relPosix) {
      throw new BadRequestError("Cannot rename the root downloads directory");
    }

    let sourceStat: fs.Stats;
    try {
      sourceStat = await fsp.stat(source.absPath);
    } catch {
      throw new NotFoundError("File or folder not found");
    }

    const parentRel = source.relPosix.includes("/")
      ? source.relPosix.slice(0, source.relPosix.lastIndexOf("/"))
      : "";
    const newRel = parentRel ? `${parentRel}/${newName}` : newName;
    const target = this.resolveUserPath(userId, newRel);

    const kind = sourceStat.isDirectory()
      ? FileEntryKind.DIRECTORY
      : FileEntryKind.FILE;

    if (source.relPosix === target.relPosix) {
      return {
        oldPath: source.relPosix,
        newPath: target.relPosix,
        name: newName,
        kind,
      };
    }

    const isCaseOnlyRename =
      source.absPath.toLowerCase() === target.absPath.toLowerCase();

    if (!isCaseOnlyRename && (await pathExists(target.absPath))) {
      throw new ConflictError(`"${newName}" already exists in this folder`);
    }

    if (isCaseOnlyRename) {
      const tempAbs = `${source.absPath}.privatedl-tmp-${Date.now()}`;
      await fsp.rename(source.absPath, tempAbs);
      await fsp.rename(tempAbs, target.absPath);
    } else {
      await fsp.rename(source.absPath, target.absPath);
    }

    DownloadArchiveService.handlePathRenamedOrMoved(
      userId,
      source.relPosix,
      target.relPosix,
      kind === FileEntryKind.DIRECTORY,
    );

    this.notifyChange(userId, parentRel);

    return {
      oldPath: source.relPosix,
      newPath: target.relPosix,
      name: newName,
      kind,
    };
  }

  static async transferEntries(
    userId: string,
    mode: "move" | "copy",
    rawPaths: string[],
    rawTargetPath: string,
    conflictStrategy: MoveConflictStrategy = MoveConflictStrategy.RENAME,
  ): Promise<BatchFileEntriesTransferResult> {
    const targetDir = this.resolveUserPath(userId, rawTargetPath);
    let targetStat: fs.Stats;
    try {
      targetStat = await fsp.stat(targetDir.absPath);
    } catch {
      throw new NotFoundError("Target directory not found");
    }
    if (!targetStat.isDirectory()) {
      throw new BadRequestError("Target path is not a directory");
    }

    const uniquePaths = Array.from(new Set(rawPaths.map((p) => normalizeRelativePosix(p))));
    let movedCount = 0;
    let copiedCount = 0;
    let skippedCount = 0;
    const errors: Array<{ path: string; reason: string }> = [];

    for (const relPath of uniquePaths) {
      if (!relPath) {
        errors.push({ path: relPath, reason: "Cannot transfer root directory" });
        continue;
      }

      try {
        const source = this.resolveUserPath(userId, relPath);
        const sourceStat = await fsp.stat(source.absPath);
        const isDir = sourceStat.isDirectory();
        const baseName = path.basename(source.absPath);

        // Guard: cannot move/copy a directory into itself or its own descendant
        if (
          isDir &&
          (targetDir.relPosix === source.relPosix ||
            targetDir.relPosix.startsWith(`${source.relPosix}/`))
        ) {
          errors.push({
            path: relPath,
            reason: "Cannot place a folder inside itself",
          });
          continue;
        }

        const directDestAbs = path.join(targetDir.absPath, baseName);
        if (mode === "move" && source.absPath === directDestAbs) {
          skippedCount++;
          continue;
        }

        let finalDestAbs = directDestAbs;
        if (await pathExists(directDestAbs)) {
          if (conflictStrategy === MoveConflictStrategy.SKIP) {
            skippedCount++;
            continue;
          }
          const unique = await resolveUniqueDestination(
            targetDir.absPath,
            baseName,
            isDir,
          );
          finalDestAbs = unique.destAbs;
        }

        if (mode === "move") {
          await moveEntryOnDisk(source.absPath, finalDestAbs);
          const finalDestRel = path
            .relative(targetDir.rootAbs, finalDestAbs)
            .split(path.sep)
            .join("/");
          DownloadArchiveService.handlePathRenamedOrMoved(
            userId,
            source.relPosix,
            finalDestRel,
            isDir,
          );
          movedCount++;
        } else {
          await fsp.cp(source.absPath, finalDestAbs, {
            recursive: true,
            force: false,
            errorOnExist: true,
          });
          copiedCount++;
        }
      } catch (err: unknown) {
        errors.push({
          path: relPath,
          reason: err instanceof Error ? err.message : "Transfer failed",
        });
      }
    }

    if (movedCount > 0 || copiedCount > 0) {
      this.notifyChange(userId, targetDir.relPosix);
    }

    return {
      movedCount,
      copiedCount,
      skippedCount,
      failedCount: errors.length,
      targetPath: targetDir.relPosix,
      errors,
    };
  }

  static async deleteEntries(
    userId: string,
    rawPaths: string[],
  ): Promise<BatchFileEntriesDeleteResult> {
    const uniquePaths = Array.from(new Set(rawPaths.map((p) => normalizeRelativePosix(p))));
    let deletedCount = 0;
    const deletedRelPaths: string[] = [];
    const errors: Array<{ path: string; reason: string }> = [];

    for (const relPath of uniquePaths) {
      if (!relPath) {
        errors.push({ path: relPath, reason: "Cannot delete root directory" });
        continue;
      }

      try {
        const target = this.resolveUserPath(userId, relPath);
        if (target.absPath === target.rootAbs) {
          errors.push({ path: relPath, reason: "Cannot delete root directory" });
          continue;
        }
        await fsp.lstat(target.absPath);
        await fsp.rm(target.absPath, { recursive: true, force: true });
        deletedRelPaths.push(target.relPosix);
        deletedCount++;
      } catch (err: unknown) {
        errors.push({
          path: relPath,
          reason: err instanceof Error ? err.message : "Delete failed",
        });
      }
    }

    if (deletedCount > 0) {
      DownloadArchiveService.handlePathsDeleted(userId, deletedRelPaths);
      this.notifyChange(userId);
    }

    return {
      deletedCount,
      failedCount: errors.length,
      errors,
    };
  }

  static async resolveDownloadFile(
    userId: string,
    rawPath: string,
  ): Promise<{
    absPath: string;
    filename: string;
    sizeBytes: number;
    mimeType: string;
  }> {
    const target = this.resolveUserPath(userId, rawPath);
    if (!target.relPosix) {
      throw new BadRequestError("Cannot download root directory directly; use ZIP download");
    }

    let stat: fs.Stats;
    try {
      stat = await fsp.stat(target.absPath);
    } catch {
      throw new NotFoundError("File not found");
    }

    if (!stat.isFile()) {
      throw new BadRequestError("Requested path is a directory; use ZIP download");
    }

    const filename = path.basename(target.absPath);
    const ext = path.extname(filename) || null;
    const { mimeType } = classifyExtension(ext);

    return {
      absPath: target.absPath,
      filename,
      sizeBytes: stat.size,
      mimeType: mimeType ?? "application/octet-stream",
    };
  }

  static async resolveZipEntries(
    userId: string,
    rawPaths: string[],
  ): Promise<ResolvedZipEntry[]> {
    const uniquePaths = Array.from(new Set(rawPaths.map((p) => normalizeRelativePosix(p))));
    const resolved: ResolvedZipEntry[] = [];
    const usedNames = new Set<string>();

    for (const relPath of uniquePaths) {
      if (!relPath) continue;
      const target = this.resolveUserPath(userId, relPath);
      let stat: fs.Stats;
      try {
        stat = await fsp.stat(target.absPath);
      } catch {
        continue;
      }

      const base = path.basename(target.absPath);
      let archiveName = base;
      if (usedNames.has(archiveName.toLowerCase())) {
        archiveName = relPath.replace(/\//g, "_");
      }
      usedNames.add(archiveName.toLowerCase());

      resolved.push({
        absPath: target.absPath,
        archiveName,
        isDirectory: stat.isDirectory(),
      });
    }

    if (resolved.length === 0) {
      throw new NotFoundError("No valid files or folders found to archive");
    }

    return resolved;
  }
}
