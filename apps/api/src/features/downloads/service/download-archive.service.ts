import crypto from "node:crypto";
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import Database from "better-sqlite3";
import { and, eq, inArray } from "drizzle-orm";
import { DownloadEngine } from "@repo/contracts";
import { resolveDownloadsRootDir } from "../../../common/config/index.js";
import { db } from "../../../common/db/index.js";
import { createScopedLogger } from "../../../common/logger/index.js";
import { mapWithConcurrency } from "../../../common/utils/async.utils.js";
import { downloadArchiveEntries } from "../schema/download.schema.js";
import type { ConcreteDownloadEngine } from "../workers/cli-runner.js";

const log = createScopedLogger("DownloadArchive");

export const YTDLP_ARCHIVE_FILENAME = ".privatedl-archive.txt";
export const GALLERYDL_ARCHIVE_FILENAME = ".privatedl-gallerydl-archive.sqlite3";
const THUMB_CACHE_DIRNAME = ".privatedl-thumbs";

function normalizeRelPosix(raw: string): string {
  return raw
    .replace(/\\/g, "/")
    .replace(/^\/+|\/+$/g, "")
    .trim();
}

function getUserRootAbs(userId: string): string {
  return path.resolve(resolveDownloadsRootDir(), userId);
}

function hasVisibleUserEntries(userRootAbs: string): boolean {
  if (!fs.existsSync(userRootAbs)) return false;
  try {
    const names = fs.readdirSync(userRootAbs);
    return names.some((name) => !name.startsWith(".privatedl"));
  } catch {
    return true;
  }
}

async function hasVisibleUserEntriesAsync(userRootAbs: string): Promise<boolean> {
  try {
    const names = await fsp.readdir(userRootAbs);
    return names.some((name) => !name.startsWith(".privatedl"));
  } catch (err: unknown) {
    const code = (err as NodeJS.ErrnoException)?.code;
    if (code === "ENOENT") return false;
    return true;
  }
}

async function pathExistsAsync(absPath: string): Promise<boolean> {
  try {
    await fsp.access(absPath);
    return true;
  } catch (err: unknown) {
    const code = (err as NodeJS.ErrnoException)?.code;
    if (code === "ENOENT" || code === "ENOTDIR") {
      return false;
    }
    // Fail-safe on transient FS errors (e.g. EMFILE/EACCES) so archive entries are not wiped
    return true;
  }
}

function removeYtDlpArchiveKeys(userRootAbs: string, keys: Set<string>): number {
  if (keys.size === 0) return 0;
  const archivePath = path.join(userRootAbs, YTDLP_ARCHIVE_FILENAME);
  if (!fs.existsSync(archivePath)) return 0;

  try {
    const raw = fs.readFileSync(archivePath, "utf8");
    const lines = raw.split(/\r?\n/);
    let removed = 0;
    const kept: string[] = [];

    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      if (keys.has(trimmed)) {
        removed++;
      } else {
        kept.push(trimmed);
      }
    }

    if (removed === 0) return 0;

    if (kept.length === 0) {
      fs.rmSync(archivePath, { force: true });
    } else {
      const tmpPath = `${archivePath}.tmp-${process.pid}-${Date.now()}`;
      fs.writeFileSync(tmpPath, `${kept.join("\n")}\n`, "utf8");
      fs.renameSync(tmpPath, archivePath);
    }
    return removed;
  } catch (err: unknown) {
    log.warn(
      { archivePath, err: err instanceof Error ? err.message : String(err) },
      "Failed to prune yt-dlp archive entries",
    );
    return 0;
  }
}

function removeGalleryDlArchiveKeys(
  userRootAbs: string,
  keys: Set<string>,
): number {
  if (keys.size === 0) return 0;
  const archivePath = path.join(userRootAbs, GALLERYDL_ARCHIVE_FILENAME);
  if (!fs.existsSync(archivePath)) return 0;

  let archiveDb: Database.Database | null = null;
  try {
    archiveDb = new Database(archivePath, { timeout: 5000 });
    const tableExists = archiveDb
      .prepare(
        "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'archive' LIMIT 1",
      )
      .get();
    if (!tableExists) return 0;

    const deleteStmt = archiveDb.prepare("DELETE FROM archive WHERE entry = ?");
    let removed = 0;
    const runDelete = archiveDb.transaction((entries: string[]) => {
      for (const entry of entries) {
        const info = deleteStmt.run(entry);
        removed += info.changes;
      }
    });
    runDelete(Array.from(keys));
    return removed;
  } catch (err: unknown) {
    log.warn(
      { archivePath, err: err instanceof Error ? err.message : String(err) },
      "Failed to prune gallery-dl archive entries",
    );
    return 0;
  } finally {
    try {
      archiveDb?.close();
    } catch {
      // ignore close errors
    }
  }
}

function clearAllArchiveFilesForUser(userRootAbs: string): void {
  const targets = [
    path.join(userRootAbs, YTDLP_ARCHIVE_FILENAME),
    path.join(userRootAbs, GALLERYDL_ARCHIVE_FILENAME),
    path.join(userRootAbs, `${GALLERYDL_ARCHIVE_FILENAME}-wal`),
    path.join(userRootAbs, `${GALLERYDL_ARCHIVE_FILENAME}-shm`),
    path.join(userRootAbs, THUMB_CACHE_DIRNAME),
  ];

  for (const target of targets) {
    try {
      fs.rmSync(target, { recursive: true, force: true });
    } catch {
      // best-effort cleanup
    }
  }
}

export class DownloadArchiveService {
  /**
   * Records a downloaded file's exact archive key and relative path for a user.
   */
  static recordEntry(
    userId: string,
    engine: ConcreteDownloadEngine,
    rawArchiveKey: string,
    rawRelPath: string,
  ): void {
    const archiveKey = rawArchiveKey.trim();
    const relPath = normalizeRelPosix(rawRelPath);
    if (!archiveKey || !relPath) return;

    const now = new Date();
    db.insert(downloadArchiveEntries)
      .values({
        id: crypto.randomUUID(),
        userId,
        engine,
        archiveKey,
        relPath,
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: [
          downloadArchiveEntries.userId,
          downloadArchiveEntries.engine,
          downloadArchiveEntries.archiveKey,
          downloadArchiveEntries.relPath,
        ],
        set: {
          updatedAt: now,
        },
      })
      .run();
  }

  /**
   * Keeps tracked archive paths synchronized when a user renames or moves a file/folder.
   */
  static handlePathRenamedOrMoved(
    userId: string,
    rawOldRelPath: string,
    rawNewRelPath: string,
    isDirectory: boolean,
  ): number {
    const oldRel = normalizeRelPosix(rawOldRelPath);
    const newRel = normalizeRelPosix(rawNewRelPath);
    if (!oldRel || !newRel || oldRel === newRel) return 0;

    const oldPrefix = `${oldRel}/`;
    const now = new Date();

    return db.transaction((tx) => {
      const rows = tx
        .select()
        .from(downloadArchiveEntries)
        .where(eq(downloadArchiveEntries.userId, userId))
        .all();

      let updatedCount = 0;
      for (const row of rows) {
        let nextRel: string | null = null;
        if (row.relPath === oldRel) {
          nextRel = newRel;
        } else if (isDirectory && row.relPath.startsWith(oldPrefix)) {
          nextRel = `${newRel}/${row.relPath.slice(oldPrefix.length)}`;
        }

        if (!nextRel || nextRel === row.relPath) continue;

        // Avoid unique constraint collision if destination already tracked
        tx.delete(downloadArchiveEntries)
          .where(
            and(
              eq(downloadArchiveEntries.userId, userId),
              eq(downloadArchiveEntries.engine, row.engine),
              eq(downloadArchiveEntries.archiveKey, row.archiveKey),
              eq(downloadArchiveEntries.relPath, nextRel),
            ),
          )
          .run();

        tx.update(downloadArchiveEntries)
          .set({ relPath: nextRel, updatedAt: now })
          .where(eq(downloadArchiveEntries.id, row.id))
          .run();
        updatedCount++;
      }

      return updatedCount;
    });
  }

  /**
   * Prunes archive keys for deleted files/folders in File Manager.
   * Also cleans any legacy/untracked archive files when the user's download root becomes empty.
   */
  static handlePathsDeleted(
    userId: string,
    rawDeletedRelPaths: string[],
  ): { prunedYtDlp: number; prunedGalleryDl: number; clearedAll: boolean } {
    const deletedPaths = rawDeletedRelPaths
      .map((p) => normalizeRelPosix(p))
      .filter(Boolean);
    const userRootAbs = getUserRootAbs(userId);

    // If the user's download root has no visible files/folders left, clear all archive state
    // (this also clears legacy archive entries created before per-file tracking existed).
    if (!hasVisibleUserEntries(userRootAbs)) {
      db.delete(downloadArchiveEntries)
        .where(eq(downloadArchiveEntries.userId, userId))
        .run();
      clearAllArchiveFilesForUser(userRootAbs);
      return { prunedYtDlp: 0, prunedGalleryDl: 0, clearedAll: true };
    }

    if (deletedPaths.length === 0) {
      return { prunedYtDlp: 0, prunedGalleryDl: 0, clearedAll: false };
    }

    const keysToPrune = db.transaction((tx) => {
      const rows = tx
        .select()
        .from(downloadArchiveEntries)
        .where(eq(downloadArchiveEntries.userId, userId))
        .all();

      const matchedIds: string[] = [];
      const candidateKeys = new Map<string, { engine: DownloadEngine; archiveKey: string }>();

      for (const row of rows) {
        const matches = deletedPaths.some(
          (del) => row.relPath === del || row.relPath.startsWith(`${del}/`),
        );
        if (matches) {
          matchedIds.push(row.id);
          candidateKeys.set(`${row.engine}::${row.archiveKey}`, {
            engine: row.engine as DownloadEngine,
            archiveKey: row.archiveKey,
          });
        }
      }

      if (matchedIds.length === 0) {
        return { ytDlpKeys: new Set<string>(), galleryDlKeys: new Set<string>() };
      }

      tx.delete(downloadArchiveEntries)
        .where(inArray(downloadArchiveEntries.id, matchedIds))
        .run();

      // Only prune an archiveKey from the binary's archive file if no surviving file still references it
      const remainingRows = tx
        .select({
          engine: downloadArchiveEntries.engine,
          archiveKey: downloadArchiveEntries.archiveKey,
        })
        .from(downloadArchiveEntries)
        .where(eq(downloadArchiveEntries.userId, userId))
        .all();

      const stillReferenced = new Set(
        remainingRows.map((r) => `${r.engine}::${r.archiveKey}`),
      );

      const ytDlpKeys = new Set<string>();
      const galleryDlKeys = new Set<string>();

      for (const [composite, info] of candidateKeys.entries()) {
        if (stillReferenced.has(composite)) continue;
        if (info.engine === DownloadEngine.YTDLP) {
          ytDlpKeys.add(info.archiveKey);
        } else if (info.engine === DownloadEngine.GALLERYDL) {
          galleryDlKeys.add(info.archiveKey);
        }
      }

      return { ytDlpKeys, galleryDlKeys };
    });

    const prunedYtDlp = removeYtDlpArchiveKeys(userRootAbs, keysToPrune.ytDlpKeys);
    const prunedGalleryDl = removeGalleryDlArchiveKeys(
      userRootAbs,
      keysToPrune.galleryDlKeys,
    );

    return { prunedYtDlp, prunedGalleryDl, clearedAll: false };
  }

  /**
   * Reconciles tracked archive entries against actual files on disk before starting a download.
   * Automatically prunes entries for files deleted outside File Manager (e.g. SSH/SMB/Docker volume).
   */
  static reconcileWithDisk(userId: string): {
    prunedYtDlp: number;
    prunedGalleryDl: number;
    clearedAll: boolean;
  } {
    const userRootAbs = getUserRootAbs(userId);

    if (!hasVisibleUserEntries(userRootAbs)) {
      const hadRows = db
        .select({ id: downloadArchiveEntries.id })
        .from(downloadArchiveEntries)
        .where(eq(downloadArchiveEntries.userId, userId))
        .get();
      if (hadRows) {
        db.delete(downloadArchiveEntries)
          .where(eq(downloadArchiveEntries.userId, userId))
          .run();
      }
      const hasArchiveFiles =
        fs.existsSync(path.join(userRootAbs, YTDLP_ARCHIVE_FILENAME)) ||
        fs.existsSync(path.join(userRootAbs, GALLERYDL_ARCHIVE_FILENAME));
      if (hasArchiveFiles) {
        clearAllArchiveFilesForUser(userRootAbs);
        return { prunedYtDlp: 0, prunedGalleryDl: 0, clearedAll: true };
      }
      return { prunedYtDlp: 0, prunedGalleryDl: 0, clearedAll: false };
    }

    const rows = db
      .select()
      .from(downloadArchiveEntries)
      .where(eq(downloadArchiveEntries.userId, userId))
      .all();

    if (rows.length === 0) {
      return { prunedYtDlp: 0, prunedGalleryDl: 0, clearedAll: false };
    }

    const missingRelPaths: string[] = [];
    for (const row of rows) {
      const absPath = path.resolve(userRootAbs, ...row.relPath.split("/"));
      const relCheck = path.relative(userRootAbs, absPath);
      if (
        !relCheck ||
        relCheck.startsWith("..") ||
        path.isAbsolute(relCheck) ||
        !fs.existsSync(absPath)
      ) {
        missingRelPaths.push(row.relPath);
      }
    }

    if (missingRelPaths.length === 0) {
      return { prunedYtDlp: 0, prunedGalleryDl: 0, clearedAll: false };
    }

    return this.handlePathsDeleted(userId, missingRelPaths);
  }

  /**
   * Non-blocking variant of `reconcileWithDisk` for background worker runs,
   * checking file existence asynchronously with bounded concurrency so large
   * archives never stall the Node.js event loop.
   */
  static async reconcileWithDiskAsync(userId: string): Promise<{
    prunedYtDlp: number;
    prunedGalleryDl: number;
    clearedAll: boolean;
  }> {
    const userRootAbs = getUserRootAbs(userId);

    if (!(await hasVisibleUserEntriesAsync(userRootAbs))) {
      const hadRows = db
        .select({ id: downloadArchiveEntries.id })
        .from(downloadArchiveEntries)
        .where(eq(downloadArchiveEntries.userId, userId))
        .get();
      if (hadRows) {
        db.delete(downloadArchiveEntries)
          .where(eq(downloadArchiveEntries.userId, userId))
          .run();
      }
      const [hasYtArchive, hasGdlArchive] = await Promise.all([
        pathExistsAsync(path.join(userRootAbs, YTDLP_ARCHIVE_FILENAME)),
        pathExistsAsync(path.join(userRootAbs, GALLERYDL_ARCHIVE_FILENAME)),
      ]);
      if (hasYtArchive || hasGdlArchive) {
        clearAllArchiveFilesForUser(userRootAbs);
        return { prunedYtDlp: 0, prunedGalleryDl: 0, clearedAll: true };
      }
      return { prunedYtDlp: 0, prunedGalleryDl: 0, clearedAll: false };
    }

    const rows = db
      .select()
      .from(downloadArchiveEntries)
      .where(eq(downloadArchiveEntries.userId, userId))
      .all();

    if (rows.length === 0) {
      return { prunedYtDlp: 0, prunedGalleryDl: 0, clearedAll: false };
    }

    const missingRelPaths: string[] = [];
    await mapWithConcurrency(rows, 32, async (row) => {
      const absPath = path.resolve(userRootAbs, ...row.relPath.split("/"));
      const relCheck = path.relative(userRootAbs, absPath);
      if (
        !relCheck ||
        relCheck.startsWith("..") ||
        path.isAbsolute(relCheck) ||
        !(await pathExistsAsync(absPath))
      ) {
        missingRelPaths.push(row.relPath);
      }
    });

    if (missingRelPaths.length === 0) {
      return { prunedYtDlp: 0, prunedGalleryDl: 0, clearedAll: false };
    }

    return this.handlePathsDeleted(userId, missingRelPaths);
  }
}
