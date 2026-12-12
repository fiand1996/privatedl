import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { and, eq, gte, sql } from "drizzle-orm";
import {
  DownloadStatus,
  FileCategory,
  type DownloadActivityDay,
  type DownloadActivityResponse,
  type DownloadStats,
  type FileCategoryStorage,
  type FileStorageStats,
} from "@repo/contracts";
import { db } from "../../../common/db/index.js";
import { downloadJobs } from "../../downloads/schema/download.schema.js";
import {
  classifyExtension,
  FilesService,
} from "../../files/service/files.service.js";

function toUtcDateKey(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export class DashboardService {
  static getDownloadStats(userId: string): DownloadStats {
    const rows = db
      .select({
        status: downloadJobs.status,
        count: sql<number>`count(*)`,
      })
      .from(downloadJobs)
      .where(eq(downloadJobs.userId, userId))
      .groupBy(downloadJobs.status)
      .all();

    const stats: DownloadStats = {
      queued: 0,
      running: 0,
      completed: 0,
      failed: 0,
      cancelled: 0,
      total: 0,
    };

    for (const row of rows) {
      const count = Number(row.count) || 0;
      stats.total += count;
      switch (row.status) {
        case DownloadStatus.QUEUED:
          stats.queued = count;
          break;
        case DownloadStatus.RUNNING:
          stats.running = count;
          break;
        case DownloadStatus.COMPLETED:
          stats.completed = count;
          break;
        case DownloadStatus.FAILED:
          stats.failed = count;
          break;
        case DownloadStatus.CANCELLED:
          stats.cancelled = count;
          break;
      }
    }

    return stats;
  }

  static getDownloadActivity(
    userId: string,
    rawDays = 14,
  ): DownloadActivityResponse {
    const days = Math.max(1, Math.min(90, Math.floor(rawDays) || 14));
    const today = new Date();
    today.setUTCHours(0, 0, 0, 0);

    const startDate = new Date(today);
    startDate.setUTCDate(startDate.getUTCDate() - (days - 1));

    const buckets = new Map<string, DownloadActivityDay>();
    for (let i = 0; i < days; i++) {
      const d = new Date(startDate);
      d.setUTCDate(startDate.getUTCDate() + i);
      const key = toUtcDateKey(d);
      buckets.set(key, {
        date: key,
        completed: 0,
        failed: 0,
        other: 0,
        total: 0,
      });
    }

    const rows = db
      .select({
        status: downloadJobs.status,
        createdAt: downloadJobs.createdAt,
      })
      .from(downloadJobs)
      .where(
        and(
          eq(downloadJobs.userId, userId),
          gte(downloadJobs.createdAt, startDate),
        ),
      )
      .all();

    for (const row of rows) {
      const key = toUtcDateKey(new Date(row.createdAt));
      const day = buckets.get(key);
      if (!day) continue;

      day.total += 1;
      if (row.status === DownloadStatus.COMPLETED) {
        day.completed += 1;
      } else if (row.status === DownloadStatus.FAILED) {
        day.failed += 1;
      } else {
        day.other += 1;
      }
    }

    return {
      days,
      series: Array.from(buckets.values()),
    };
  }

  static async getStorageStats(userId: string): Promise<FileStorageStats> {
    const { absPath: userRoot } = FilesService.resolveUserPath(userId, "");
    const categoryTotals = new Map<FileCategory, FileCategoryStorage>();
    let totalBytes = 0;
    let fileCount = 0;
    let folderCount = 0;

    const addCategoryFile = (category: FileCategory, bytes: number) => {
      const existing = categoryTotals.get(category);
      if (existing) {
        existing.bytes += bytes;
        existing.fileCount += 1;
      } else {
        categoryTotals.set(category, {
          category,
          bytes,
          fileCount: 1,
        });
      }
    };

    const walk = async (dirPath: string): Promise<void> => {
      let dirents: fs.Dirent[];
      try {
        dirents = await fsp.readdir(dirPath, { withFileTypes: true });
      } catch {
        return;
      }

      await Promise.all(
        dirents.map(async (dirent) => {
          if (dirent.name.startsWith(".privatedl")) return;
          const entryPath = path.join(dirPath, dirent.name);
          if (dirent.isDirectory()) {
            folderCount += 1;
            await walk(entryPath);
            return;
          }
          if (dirent.isFile()) {
            try {
              const fileStat = await fsp.stat(entryPath);
              fileCount += 1;
              totalBytes += fileStat.size;
              const { category } = classifyExtension(
                path.extname(dirent.name) || null,
              );
              addCategoryFile(category, fileStat.size);
            } catch {
              // ignore vanished files during concurrent downloads
            }
          }
        }),
      );
    };

    await walk(userRoot);

    const byCategory = Array.from(categoryTotals.values()).sort(
      (a, b) => b.bytes - a.bytes,
    );

    return {
      totalBytes,
      fileCount,
      folderCount,
      byCategory,
    };
  }
}
