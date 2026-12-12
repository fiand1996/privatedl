import crypto from "node:crypto";
import { and, desc, eq, lte } from "drizzle-orm";
import {
  DownloadEngine,
  DownloadStatus,
  type DownloadWatchRecord,
  type RunDownloadWatchResult,
} from "@repo/contracts";
import { db } from "../../../common/db/index.js";
import { NotFoundError } from "../../../common/errors/index.js";
import { createScopedLogger } from "../../../common/logger/index.js";
import { downloadJobs } from "../../downloads/schema/download.schema.js";
import { DownloadService } from "../../downloads/service/download.service.js";
import { FilesService } from "../../files/service/files.service.js";
import { downloadWatches, type DownloadWatchRow } from "../schema/watch.schema.js";
import type {
  CreateDownloadWatchDto,
  UpdateDownloadWatchDto,
} from "../dto/watch.dto.js";

const log = createScopedLogger("WatchService");

function computeNextRunAt(from: Date, intervalMinutes: number): Date {
  return new Date(from.getTime() + intervalMinutes * 60_000);
}

export class WatchService {
  static formatRecord(row: DownloadWatchRow): DownloadWatchRecord {
    return {
      id: row.id,
      userId: row.userId,
      name: row.name,
      url: row.url,
      engine: row.engine as DownloadEngine,
      targetSubPath: row.targetSubPath,
      intervalMinutes: row.intervalMinutes,
      enabled: row.enabled,
      lastRunAt: row.lastRunAt ? new Date(row.lastRunAt).toISOString() : null,
      nextRunAt: row.nextRunAt ? new Date(row.nextRunAt).toISOString() : null,
      lastJobId: row.lastJobId ?? null,
      createdAt: new Date(row.createdAt).toISOString(),
      updatedAt: new Date(row.updatedAt).toISOString(),
    };
  }

  static list(userId: string): DownloadWatchRecord[] {
    const rows = db
      .select()
      .from(downloadWatches)
      .where(eq(downloadWatches.userId, userId))
      .orderBy(desc(downloadWatches.createdAt))
      .all();
    return rows.map((r) => this.formatRecord(r));
  }

  static getById(userId: string, watchId: string): DownloadWatchRecord {
    const row = db
      .select()
      .from(downloadWatches)
      .where(
        and(eq(downloadWatches.id, watchId), eq(downloadWatches.userId, userId)),
      )
      .get();
    if (!row) {
      throw new NotFoundError("Watch entry not found");
    }
    return this.formatRecord(row);
  }

  static create(
    userId: string,
    input: CreateDownloadWatchDto,
  ): DownloadWatchRecord {
    const resolvedTarget = FilesService.resolveUserPath(
      userId,
      input.targetSubPath ?? "",
    );
    const now = new Date();
    const enabled = input.enabled ?? true;
    const intervalMinutes = input.intervalMinutes ?? 360;
    const id = crypto.randomUUID();

    db.insert(downloadWatches)
      .values({
        id,
        userId,
        name: input.name,
        url: input.url,
        engine: input.engine ?? DownloadEngine.AUTO,
        targetSubPath: resolvedTarget.relPosix,
        intervalMinutes,
        enabled,
        lastRunAt: null,
        nextRunAt: enabled ? computeNextRunAt(now, intervalMinutes) : null,
        lastJobId: null,
        createdAt: now,
        updatedAt: now,
      })
      .run();

    return this.getById(userId, id);
  }

  static update(
    userId: string,
    watchId: string,
    input: UpdateDownloadWatchDto,
  ): DownloadWatchRecord {
    const existing = db
      .select()
      .from(downloadWatches)
      .where(
        and(eq(downloadWatches.id, watchId), eq(downloadWatches.userId, userId)),
      )
      .get();
    if (!existing) {
      throw new NotFoundError("Watch entry not found");
    }

    const now = new Date();
    const nextEnabled = input.enabled ?? existing.enabled;
    const nextInterval = input.intervalMinutes ?? existing.intervalMinutes;
    const targetSubPath =
      input.targetSubPath !== undefined
        ? FilesService.resolveUserPath(userId, input.targetSubPath).relPosix
        : existing.targetSubPath;

    let nextRunAt = existing.nextRunAt;
    if (!nextEnabled) {
      nextRunAt = null;
    } else if (!existing.enabled || input.intervalMinutes !== undefined) {
      const base = existing.lastRunAt ? new Date(existing.lastRunAt) : now;
      const computed = computeNextRunAt(base, nextInterval);
      nextRunAt = computed.getTime() < now.getTime()
        ? computeNextRunAt(now, nextInterval)
        : computed;
    }

    db.update(downloadWatches)
      .set({
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.url !== undefined ? { url: input.url } : {}),
        ...(input.engine !== undefined ? { engine: input.engine } : {}),
        targetSubPath,
        intervalMinutes: nextInterval,
        enabled: nextEnabled,
        nextRunAt,
        updatedAt: now,
      })
      .where(
        and(eq(downloadWatches.id, watchId), eq(downloadWatches.userId, userId)),
      )
      .run();

    return this.getById(userId, watchId);
  }

  static delete(userId: string, watchId: string): { deleted: boolean } {
    const existing = db
      .select()
      .from(downloadWatches)
      .where(
        and(eq(downloadWatches.id, watchId), eq(downloadWatches.userId, userId)),
      )
      .get();
    if (!existing) {
      throw new NotFoundError("Watch entry not found");
    }

    db.delete(downloadWatches)
      .where(
        and(eq(downloadWatches.id, watchId), eq(downloadWatches.userId, userId)),
      )
      .run();

    return { deleted: true };
  }

  static async runNow(
    userId: string,
    watchId: string,
  ): Promise<RunDownloadWatchResult> {
    const existing = db
      .select()
      .from(downloadWatches)
      .where(
        and(eq(downloadWatches.id, watchId), eq(downloadWatches.userId, userId)),
      )
      .get();
    if (!existing) {
      throw new NotFoundError("Watch entry not found");
    }

    const result = await DownloadService.enqueue(userId, {
      urls: [existing.url],
      engine: existing.engine as DownloadEngine,
      targetSubPath: existing.targetSubPath,
    });
    const job = result.jobs[0];
    const now = new Date();

    db.update(downloadWatches)
      .set({
        lastRunAt: now,
        nextRunAt: existing.enabled
          ? computeNextRunAt(now, existing.intervalMinutes)
          : null,
        lastJobId: job?.id ?? existing.lastJobId,
        updatedAt: now,
      })
      .where(eq(downloadWatches.id, existing.id))
      .run();

    return {
      watch: this.getById(userId, existing.id),
      job,
    };
  }

  static async processDueWatches(): Promise<number> {
    const now = new Date();
    const dueRows = db
      .select()
      .from(downloadWatches)
      .where(
        and(
          eq(downloadWatches.enabled, true),
          lte(downloadWatches.nextRunAt, now),
        ),
      )
      .all();

    let triggered = 0;

    for (const row of dueRows) {
      try {
        if (row.lastJobId) {
          const prevJob = db
            .select({ status: downloadJobs.status })
            .from(downloadJobs)
            .where(eq(downloadJobs.id, row.lastJobId))
            .get();
          if (
            prevJob &&
            (prevJob.status === DownloadStatus.QUEUED ||
              prevJob.status === DownloadStatus.RUNNING)
          ) {
            db.update(downloadWatches)
              .set({
                nextRunAt: computeNextRunAt(now, row.intervalMinutes),
                updatedAt: now,
              })
              .where(eq(downloadWatches.id, row.id))
              .run();
            continue;
          }
        }

        await this.runNow(row.userId, row.id);
        triggered += 1;
      } catch (err) {
        log.warn(
          { watchId: row.id, userId: row.userId, err },
          "Failed to trigger scheduled watch",
        );
      }
    }

    return triggered;
  }
}
