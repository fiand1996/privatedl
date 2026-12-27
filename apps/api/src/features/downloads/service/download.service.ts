import crypto from "node:crypto";
import { and, desc, eq, sql } from "drizzle-orm";
import {
  DownloadEngine,
  DownloadStatus,
  SseEventType,
  type DownloadJobRecord,
  type EnqueueDownloadsResult,
  type PaginationMeta,
} from "@repo/contracts";
import { db } from "../../../common/db/index.js";
import { downloadQueue } from "../../../common/queue/index.js";
import { sseManager } from "../../../common/sse/sse-manager.js";
import { BadRequestError, NotFoundError } from "../../../common/errors/index.js";
import { createScopedLogger } from "../../../common/logger/index.js";
import { FilesService } from "../../files/service/files.service.js";
import { SettingsService } from "../../settings/service/settings.service.js";
import { downloadJobs, type DownloadJobRow } from "../schema/download.schema.js";
import type { EnqueueDownloadsDto, QueryDownloadsDto } from "../dto/download.dto.js";
import {
  cancelActiveDownload,
  clearCancelledDownloadFlag,
  removeBullMqJobsForDownload,
} from "../workers/download.worker.js";
import { downloadLogStore } from "../workers/download-log-store.js";

const log = createScopedLogger("DownloadService");

export class DownloadService {
  static formatRecord(row: DownloadJobRow): DownloadJobRecord {
    return {
      id: row.id,
      userId: row.userId,
      url: row.url,
      engine: row.engine as DownloadEngine,
      status: row.status as DownloadStatus,
      title: row.title ?? null,
      targetSubPath: row.targetSubPath,
      outputPath: row.outputPath ?? null,
      progressPercent: row.progressPercent ?? null,
      downloadedItems: row.downloadedItems,
      totalItems: row.totalItems ?? null,
      errorMessage: row.errorMessage ?? null,
      createdAt: new Date(row.createdAt).toISOString(),
      updatedAt: new Date(row.updatedAt).toISOString(),
      completedAt: row.completedAt ? new Date(row.completedAt).toISOString() : null,
    };
  }

  static list(
    userId: string,
    query: QueryDownloadsDto,
  ): { jobs: DownloadJobRecord[]; pagination: PaginationMeta } {
    const { page = 1, limit = 25, status, engine } = query;
    const offset = (page - 1) * limit;

    const conditions = [eq(downloadJobs.userId, userId)];
    if (status) conditions.push(eq(downloadJobs.status, status));
    if (engine) conditions.push(eq(downloadJobs.engine, engine));
    const whereClause = and(...conditions);

    const total =
      db
        .select({ count: sql<number>`count(*)` })
        .from(downloadJobs)
        .where(whereClause)
        .get()?.count ?? 0;

    const rows = db
      .select()
      .from(downloadJobs)
      .where(whereClause)
      .orderBy(desc(downloadJobs.createdAt))
      .limit(limit)
      .offset(offset)
      .all();

    const totalPages = Math.ceil(total / limit) || 1;
    return {
      jobs: rows.map((r) => this.formatRecord(r)),
      pagination: {
        page,
        limit,
        total,
        totalPages,
        hasNext: page < totalPages,
        hasPrev: page > 1,
      },
    };
  }

  static getById(userId: string, jobId: string): DownloadJobRecord {
    const row = db
      .select()
      .from(downloadJobs)
      .where(and(eq(downloadJobs.id, jobId), eq(downloadJobs.userId, userId)))
      .get();

    if (!row) {
      throw new NotFoundError("Download job not found");
    }
    return this.formatRecord(row);
  }

  static async enqueue(
    userId: string,
    input: EnqueueDownloadsDto,
  ): Promise<EnqueueDownloadsResult> {
    // Validate targetSubPath stays inside user's static download root
    const resolvedTarget = FilesService.resolveUserPath(
      userId,
      input.targetSubPath || "",
    );

    const now = new Date();
    const createdRows = db.transaction((tx) => {
      const inserted: DownloadJobRow[] = [];
      for (const url of input.urls) {
        const id = crypto.randomUUID();
        const row = tx
          .insert(downloadJobs)
          .values({
            id,
            userId,
            url,
            engine: input.engine ?? DownloadEngine.AUTO,
            status: DownloadStatus.QUEUED,
            targetSubPath: resolvedTarget.relPosix,
            createdAt: now,
            updatedAt: now,
          })
          .returning()
          .get();
        inserted.push(row);
      }
      return inserted;
    });

    const appSettings = await SettingsService.getSettings();
    const attempts = Math.max(1, appSettings.maxRetriesPerJob + 1);

    try {
      await downloadQueue.addBulk(
        createdRows.map((row) => ({
          name: `download:${row.engine}`,
          data: {
            jobId: row.id,
            userId: row.userId,
            url: row.url,
            engine: row.engine,
            targetSubPath: row.targetSubPath,
          },
          opts: { jobId: row.id, attempts },
        })),
      );
    } catch (err) {
      const errorMessage =
        "Failed to push download job to queue (Redis unavailable)";
      log.warn(
        { err, count: createdRows.length },
        "Failed to push download jobs to Redis BullMQ queue",
      );
      const failedAt = new Date();
      for (const row of createdRows) {
        db.update(downloadJobs)
          .set({
            status: DownloadStatus.FAILED,
            errorMessage,
            updatedAt: failedAt,
          })
          .where(eq(downloadJobs.id, row.id))
          .run();
        row.status = DownloadStatus.FAILED;
        row.errorMessage = errorMessage;
        row.updatedAt = failedAt;

        sseManager.sendToUser(userId, SseEventType.DOWNLOAD_FAILED, {
          jobId: row.id,
          userId,
          engine: row.engine,
          status: DownloadStatus.FAILED,
          message: errorMessage,
        });
      }

      return {
        jobs: createdRows.map((r) => this.formatRecord(r)),
        queuedCount: 0,
      };
    }

    for (const row of createdRows) {
      sseManager.sendToUser(userId, SseEventType.DOWNLOAD_QUEUED, {
        jobId: row.id,
        userId,
        engine: row.engine,
        status: DownloadStatus.QUEUED,
      });
    }

    return {
      jobs: createdRows.map((r) => this.formatRecord(r)),
      queuedCount: createdRows.length,
    };
  }

  static async cancel(userId: string, jobId: string): Promise<DownloadJobRecord> {
    const existing = db
      .select()
      .from(downloadJobs)
      .where(and(eq(downloadJobs.id, jobId), eq(downloadJobs.userId, userId)))
      .get();

    if (!existing) {
      throw new NotFoundError("Download job not found");
    }

    const updated = db
      .update(downloadJobs)
      .set({
        status: DownloadStatus.CANCELLED,
        updatedAt: new Date(),
      })
      .where(eq(downloadJobs.id, jobId))
      .returning()
      .get();

    const wasActive = cancelActiveDownload(jobId);
    if (!wasActive) {
      downloadLogStore.append(jobId, "system", "Download cancelled by user");
      downloadLogStore.markCompleted(jobId, DownloadStatus.CANCELLED);
    }
    await removeBullMqJobsForDownload(jobId);

    sseManager.sendToUser(userId, SseEventType.DOWNLOAD_CANCELLED, {
      jobId,
      userId,
      engine: existing.engine,
      status: DownloadStatus.CANCELLED,
    });

    return this.formatRecord(updated);
  }

  static async retry(userId: string, jobId: string): Promise<DownloadJobRecord> {
    const existing = db
      .select()
      .from(downloadJobs)
      .where(and(eq(downloadJobs.id, jobId), eq(downloadJobs.userId, userId)))
      .get();

    if (!existing) {
      throw new NotFoundError("Download job not found");
    }

    if (
      existing.status !== DownloadStatus.FAILED &&
      existing.status !== DownloadStatus.CANCELLED
    ) {
      throw new BadRequestError(
        "Only failed or cancelled download jobs can be retried",
      );
    }

    clearCancelledDownloadFlag(jobId);

    const now = new Date();
    const updated = db
      .update(downloadJobs)
      .set({
        status: DownloadStatus.QUEUED,
        errorMessage: null,
        completedAt: null,
        updatedAt: now,
      })
      .where(eq(downloadJobs.id, jobId))
      .returning()
      .get();

    const appSettings = await SettingsService.getSettings();
    const attempts = Math.max(1, appSettings.maxRetriesPerJob + 1);

    try {
      await removeBullMqJobsForDownload(jobId);

      // Use a unique BullMQ jobId on retry so BullMQ never silently deduplicates
      // against an old active/draining/failed Redis job with the same ID.
      await downloadQueue.add(
        `download:${updated.engine}`,
        {
          jobId: updated.id,
          userId: updated.userId,
          url: updated.url,
          engine: updated.engine,
          targetSubPath: updated.targetSubPath,
        },
        { jobId: `${updated.id}:retry:${Date.now()}`, attempts },
      );
    } catch (err) {
      const errorMessage =
        "Failed to re-enqueue download job (Redis unavailable)";
      log.warn(
        { err, jobId: updated.id },
        "Failed to re-enqueue download job to Redis BullMQ queue",
      );
      const failedRow = db
        .update(downloadJobs)
        .set({
          status: DownloadStatus.FAILED,
          errorMessage,
          updatedAt: new Date(),
        })
        .where(eq(downloadJobs.id, jobId))
        .returning()
        .get();

      sseManager.sendToUser(userId, SseEventType.DOWNLOAD_FAILED, {
        jobId: updated.id,
        userId,
        engine: updated.engine,
        status: DownloadStatus.FAILED,
        message: errorMessage,
      });

      return this.formatRecord(failedRow);
    }

    sseManager.sendToUser(userId, SseEventType.DOWNLOAD_QUEUED, {
      jobId: updated.id,
      userId,
      engine: updated.engine,
      status: DownloadStatus.QUEUED,
    });

    return this.formatRecord(updated);
  }

  static async delete(
    userId: string,
    jobId: string,
  ): Promise<{ deleted: boolean }> {
    const existing = db
      .select()
      .from(downloadJobs)
      .where(and(eq(downloadJobs.id, jobId), eq(downloadJobs.userId, userId)))
      .get();

    if (!existing) {
      throw new NotFoundError("Download job not found");
    }

    // Stop any running CLI child process first so it doesn't leak a BullMQ concurrency slot
    cancelActiveDownload(jobId);

    db.delete(downloadJobs).where(eq(downloadJobs.id, jobId)).run();
    downloadLogStore.markCompleted(jobId, DownloadStatus.CANCELLED);
    downloadLogStore.clear(jobId);
    await removeBullMqJobsForDownload(jobId);

    return { deleted: true };
  }
}
