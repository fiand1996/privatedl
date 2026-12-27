import fs from "node:fs";
import type { ChildProcess } from "node:child_process";
import { UnrecoverableError, Worker, type Job } from "bullmq";
import { and, eq, inArray, ne } from "drizzle-orm";
import type { Redis } from "ioredis";
import {
  DownloadEngine,
  DownloadStatus,
  SiteProxyPolicy,
  SseEventType,
} from "@repo/contracts";
import { CONFIG } from "../../../common/config/index.js";
import { db } from "../../../common/db/index.js";
import {
  DOWNLOAD_PROCESSING_QUEUE,
  createRedisConnection,
  downloadQueue,
} from "../../../common/queue/index.js";
import { sseManager } from "../../../common/sse/sse-manager.js";
import { createScopedLogger } from "../../../common/logger/index.js";
import { withTimeout } from "../../../common/utils/async.utils.js";
import { FilesService } from "../../files/service/files.service.js";
import { SiteProfileService } from "../../site-profiles/service/site-profile.service.js";
import { ProxyService } from "../../proxies/service/proxy.service.js";
import { SettingsService } from "../../settings/service/settings.service.js";
import { downloadJobs } from "../schema/download.schema.js";
import { DownloadArchiveService } from "../service/download-archive.service.js";
import {
  chooseEngineOrder,
  isProxyFailureError,
  killChildProcessTree,
  runNativeDownloaderCli,
  type CliProgressUpdate,
  type CliRunResult,
  type ConcreteDownloadEngine,
} from "./cli-runner.js";
import { downloadLogStore } from "./download-log-store.js";

const log = createScopedLogger("DownloadWorker");

const PROGRESS_THROTTLE_MS = 500;
const KILL_GRACE_PERIOD_MS = 5000;
const SHUTDOWN_REQUEUE_TIMEOUT_MS = 3000;
const PRE_SPAWN_CANCEL_TTL_MS = 5 * 60 * 1000;
const MAX_PRE_SPAWN_CANCEL_ENTRIES = 1000;
const QUEUE_SCAN_BATCH_SIZE = 500;
const QUEUE_SCAN_MAX_PER_STATE = 20_000;

type BullMqJobState =
  | "waiting"
  | "paused"
  | "delayed"
  | "prioritized"
  | "failed"
  | "completed"
  | "active";

export interface DownloadQueueJobData {
  jobId: string;
  userId: string;
  url: string;
  engine: DownloadEngine;
  targetSubPath: string;
}

interface ActiveExecution {
  userId: string;
  child: ChildProcess | null;
  cancelled: boolean;
  interruptedByShutdown: boolean;
  done: Promise<void>;
  resolveDone: () => void;
}

let activeWorker: Worker<DownloadQueueJobData> | null = null;
let workerRedisConnection: Redis | null = null;
let workerShuttingDown = false;
let reconcileInFlight: Promise<{
  removedOrphans: number;
  requeuedJobs: number;
}> | null = null;

const activeExecutions = new Map<string, ActiveExecution>();
const preSpawnCancelledJobIds = new Map<string, number>();
const reconcilingArchiveUsers = new Set<string>();
const shutdownRequeuedJobIds = new Set<string>();

function prunePreSpawnCancelledJobIds(now = Date.now()): void {
  for (const [id, expiresAt] of preSpawnCancelledJobIds.entries()) {
    if (expiresAt <= now) {
      preSpawnCancelledJobIds.delete(id);
    }
  }
  while (preSpawnCancelledJobIds.size > MAX_PRE_SPAWN_CANCEL_ENTRIES) {
    const oldestKey = preSpawnCancelledJobIds.keys().next().value;
    if (oldestKey === undefined) break;
    preSpawnCancelledJobIds.delete(oldestKey);
  }
}

function markPreSpawnCancelled(jobId: string): void {
  const now = Date.now();
  prunePreSpawnCancelledJobIds(now);
  preSpawnCancelledJobIds.delete(jobId);
  preSpawnCancelledJobIds.set(jobId, now + PRE_SPAWN_CANCEL_TTL_MS);
}

function isPreSpawnCancelled(jobId: string): boolean {
  const expiresAt = preSpawnCancelledJobIds.get(jobId);
  if (expiresAt === undefined) return false;
  if (expiresAt <= Date.now()) {
    preSpawnCancelledJobIds.delete(jobId);
    return false;
  }
  return true;
}

function hasOtherActiveExecutionForUser(
  userId: string,
  excludeJobId: string,
): boolean {
  for (const [id, exec] of activeExecutions.entries()) {
    if (id !== excludeJobId && exec.userId === userId) {
      return true;
    }
  }
  return false;
}

export function setDownloadWorkerConcurrency(concurrency: number): void {
  if (activeWorker) {
    activeWorker.concurrency = Math.max(1, Math.min(16, Math.floor(concurrency)));
  }
}

export function clearCancelledDownloadFlag(jobId: string): void {
  preSpawnCancelledJobIds.delete(jobId);
}

export function resetWorkerShutdownState(): void {
  workerShuttingDown = false;
  shutdownRequeuedJobIds.clear();
}

export function getPreSpawnCancelledCount(): number {
  prunePreSpawnCancelledJobIds();
  return preSpawnCancelledJobIds.size;
}

function terminateChildProcess(child: ChildProcess): void {
  killChildProcessTree(child, "SIGTERM");

  const killTimer = setTimeout(() => {
    if (child.exitCode === null && child.signalCode === null) {
      killChildProcessTree(child, "SIGKILL");
    }
  }, KILL_GRACE_PERIOD_MS);
  killTimer.unref();

  child.once("close", () => {
    clearTimeout(killTimer);
  });
}

export function cancelActiveDownload(jobId: string): boolean {
  const execution = activeExecutions.get(jobId);
  if (!execution) {
    markPreSpawnCancelled(jobId);
    return false;
  }

  execution.cancelled = true;
  if (execution.child) {
    terminateChildProcess(execution.child);
  }
  return true;
}

/**
 * Interrupts all currently running CLI child processes for graceful server shutdown.
 * Unlike user cancellation, interrupted jobs are reset to QUEUED so they resume cleanly on restart.
 */
export function interruptActiveDownloadsForShutdown(): number {
  workerShuttingDown = true;
  let count = 0;
  for (const execution of activeExecutions.values()) {
    execution.interruptedByShutdown = true;
    if (execution.child) {
      terminateChildProcess(execution.child);
    }
    count++;
  }
  return count;
}

/**
 * Paginates BullMQ job queries per state so large queues (>500 entries) are never truncated.
 */
async function listAllQueueJobs(
  states: BullMqJobState[],
): Promise<Job<DownloadQueueJobData>[]> {
  const all: Job<DownloadQueueJobData>[] = [];
  for (const state of states) {
    let start = 0;
    while (start < QUEUE_SCAN_MAX_PER_STATE) {
      const batch = await downloadQueue.getJobs(
        [state as never],
        start,
        start + QUEUE_SCAN_BATCH_SIZE - 1,
      );
      if (!Array.isArray(batch) || batch.length === 0) break;
      all.push(...(batch as Job<DownloadQueueJobData>[]));
      if (batch.length < QUEUE_SCAN_BATCH_SIZE) break;
      start += QUEUE_SCAN_BATCH_SIZE;
    }
  }
  return all;
}

/**
 * Removes all non-active BullMQ jobs belonging to a given download jobId
 * (including retried jobs whose BullMQ ID carries a `:retry:` suffix).
 */
export async function removeBullMqJobsForDownload(jobId: string): Promise<number> {
  let removed = 0;
  try {
    const direct = await downloadQueue.getJob(jobId);
    if (direct) {
      const state = await direct.getState().catch(() => null);
      if (state !== "active") {
        await direct.remove().catch(() => {});
        removed++;
      }
    }

    const candidates = await listAllQueueJobs([
      "waiting",
      "paused",
      "delayed",
      "prioritized",
      "failed",
      "completed",
    ]);
    for (const qJob of candidates) {
      if (qJob.data?.jobId === jobId || String(qJob.id) === jobId) {
        await qJob.remove().catch(() => {});
        removed++;
      }
    }
  } catch {
    // ignore if Redis is offline
  }
  return removed;
}

function isJobCancelledInDb(jobId: string): boolean {
  const row = db
    .select({ status: downloadJobs.status })
    .from(downloadJobs)
    .where(eq(downloadJobs.id, jobId))
    .get();
  return !row || row.status === DownloadStatus.CANCELLED;
}

function resolveBinaryForEngine(engine: ConcreteDownloadEngine): string {
  return engine === DownloadEngine.YTDLP
    ? CONFIG.YTDLP_BIN
    : CONFIG.GALLERYDL_BIN;
}

export async function processDownloadJob(
  job: Pick<Job<DownloadQueueJobData>, "data" | "attemptsMade" | "opts">,
): Promise<void> {
  const { jobId, userId, url, engine, targetSubPath } = job.data;
  const maxAttempts = job.opts.attempts ?? 1;
  const currentAttempt = job.attemptsMade + 1;
  const isFinalAttempt = currentAttempt >= maxAttempts;

  // If a previous execution of this jobId is still draining SIGTERM (e.g. fast cancel -> retry), wait for it.
  const previousExecution = activeExecutions.get(jobId);
  if (previousExecution) {
    await previousExecution.done;
  }

  const existingJob = db
    .select({
      status: downloadJobs.status,
      downloadedItems: downloadJobs.downloadedItems,
    })
    .from(downloadJobs)
    .where(eq(downloadJobs.id, jobId))
    .get();

  if (
    isPreSpawnCancelled(jobId) ||
    !existingJob ||
    existingJob.status === DownloadStatus.CANCELLED ||
    existingJob.status === DownloadStatus.COMPLETED
  ) {
    preSpawnCancelledJobIds.delete(jobId);
    log.info({ jobId, userId }, "Skipping download job because it was cancelled, completed, or deleted");
    return;
  }

  if (workerShuttingDown) {
    // Re-enqueue back into Redis instead of returning silently (which would mark the BullMQ job COMPLETED)
    await requeueJobForShutdownResume(job.data, maxAttempts);
    return;
  }

  let resolveDone!: () => void;
  const done = new Promise<void>((resolve) => {
    resolveDone = resolve;
  });

  const execution: ActiveExecution = {
    userId,
    child: null,
    cancelled: false,
    interruptedByShutdown: false,
    done,
    resolveDone,
  };
  activeExecutions.set(jobId, execution);

  try {
    const initialDownloadedItems = existingJob.downloadedItems ?? 0;
    const siteResolution = SiteProfileService.resolveForDownload(userId, url);
    const effectiveTargetSubPath =
      (targetSubPath || "").trim() || siteResolution.options.defaultSubPath || "";

    const resolvedTarget = FilesService.resolveUserPath(
      userId,
      effectiveTargetSubPath,
    );
    fs.mkdirSync(resolvedTarget.absPath, { recursive: true });

    if (
      !hasOtherActiveExecutionForUser(userId, jobId) &&
      !reconcilingArchiveUsers.has(userId)
    ) {
      reconcilingArchiveUsers.add(userId);
      try {
        await DownloadArchiveService.reconcileWithDiskAsync(userId);
      } catch (err: unknown) {
        log.warn(
          { jobId, userId, err: err instanceof Error ? err.message : String(err) },
          "Failed to reconcile download archive with disk",
        );
      } finally {
        reconcilingArchiveUsers.delete(userId);
      }
    }

    const proxyPolicy = siteResolution.options.proxyPolicy;
    const selectedProxy =
      proxyPolicy === SiteProxyPolicy.DIRECT
        ? null
        : proxyPolicy === SiteProxyPolicy.PROXY
          ? ProxyService.selectProxyForDownload(userId, { force: true })
          : ProxyService.selectProxyForDownload(userId);

    if (proxyPolicy === SiteProxyPolicy.PROXY && !selectedProxy) {
      downloadLogStore.append(
        jobId,
        "system",
        "Site profile requested Force Proxy, but no enabled proxies are configured — falling back to direct",
      );
    }

    const effectiveRequestedEngine =
      engine === DownloadEngine.AUTO &&
      siteResolution.defaultEngine !== DownloadEngine.AUTO
        ? siteResolution.defaultEngine
        : engine;
    const enginesToTry = chooseEngineOrder(effectiveRequestedEngine, url);

    if (execution.interruptedByShutdown || workerShuttingDown) {
      await handleShutdownInterrupt(job.data, enginesToTry[0]!, maxAttempts);
      return;
    }

    if (execution.cancelled || isJobCancelledInDb(jobId)) {
      downloadLogStore.append(jobId, "system", "Download cancelled by user");
      downloadLogStore.markCompleted(jobId, DownloadStatus.CANCELLED);
      return;
    }

    log.info(
      {
        jobId,
        userId,
        requestedEngine: engine,
        enginesToTry,
        targetSubPath: resolvedTarget.relPosix,
        proxy: selectedProxy?.displayUrl ?? null,
        attempt: currentAttempt,
        maxAttempts,
      },
      "Starting native CLI download job",
    );

    const startedUpdate = db
      .update(downloadJobs)
      .set({
        status: DownloadStatus.RUNNING,
        errorMessage: null,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(downloadJobs.id, jobId),
          ne(downloadJobs.status, DownloadStatus.CANCELLED),
          ne(downloadJobs.status, DownloadStatus.COMPLETED),
        ),
      )
      .run();

    if (startedUpdate.changes === 0) {
      log.info(
        { jobId, userId },
        "Skipping download job because it became cancelled, completed, or deleted before start",
      );
      return;
    }

    sseManager.sendToUser(userId, SseEventType.DOWNLOAD_PROGRESS, {
      jobId,
      userId,
      engine,
      status: DownloadStatus.RUNNING,
      progressPercent: 0,
    });

    let primaryResult: CliRunResult | null = null;
    let chosenErrorResult: CliRunResult | null = null;
    let lastAttemptedEngine: ConcreteDownloadEngine = enginesToTry[0]!;
    const latestProgress: CliProgressUpdate = {};

    for (let i = 0; i < enginesToTry.length; i++) {
      const currentEngine = enginesToTry[i]!;
      lastAttemptedEngine = currentEngine;

      if (execution.interruptedByShutdown || workerShuttingDown) {
        await handleShutdownInterrupt(
          job.data,
          currentEngine,
          maxAttempts,
          latestProgress,
        );
        return;
      }

      if (execution.cancelled || isJobCancelledInDb(jobId)) {
        downloadLogStore.append(jobId, "system", "Download cancelled by user");
        downloadLogStore.markCompleted(jobId, DownloadStatus.CANCELLED);
        return;
      }

      const bin = resolveBinaryForEngine(currentEngine);
      let lastProgressEmitAt = 0;

      downloadLogStore.append(
        jobId,
        "system",
        `[attempt ${currentAttempt}/${maxAttempts}] Starting ${currentEngine} (${
          selectedProxy ? `proxy: ${selectedProxy.displayUrl}` : "direct"
        })`,
      );

      const persistProgress = (update: CliProgressUpdate, force = false): void => {
        if (update.progressPercent !== undefined) {
          latestProgress.progressPercent = update.progressPercent;
        }
        if (update.downloadedItems !== undefined) {
          latestProgress.downloadedItems = update.downloadedItems;
        }
        if (update.totalItems !== undefined) {
          latestProgress.totalItems = update.totalItems;
        }
        if (update.title !== undefined) {
          latestProgress.title = update.title;
        }
        if (update.outputPath !== undefined) {
          latestProgress.outputPath = update.outputPath;
        }

        if (execution.cancelled || execution.interruptedByShutdown) return;
        const now = Date.now();
        if (!force && now - lastProgressEmitAt < PROGRESS_THROTTLE_MS) {
          return;
        }
        lastProgressEmitAt = now;

        const patch: Partial<typeof downloadJobs.$inferInsert> = {
          engine: currentEngine,
          updatedAt: new Date(),
        };
        if (update.progressPercent !== undefined) {
          patch.progressPercent = update.progressPercent;
        }
        if (update.downloadedItems !== undefined) {
          patch.downloadedItems = update.downloadedItems;
        }
        if (update.totalItems !== undefined) {
          patch.totalItems = update.totalItems;
        }
        if (update.title !== undefined) {
          patch.title = update.title;
        }
        if (update.outputPath !== undefined) {
          patch.outputPath = update.outputPath;
        }

        db.update(downloadJobs).set(patch).where(eq(downloadJobs.id, jobId)).run();

        sseManager.sendToUser(userId, SseEventType.DOWNLOAD_PROGRESS, {
          jobId,
          userId,
          engine: currentEngine,
          status: DownloadStatus.RUNNING,
          ...update,
        });
      };

      const cliSiteProfile = SiteProfileService.prepareCliExecution(
        userId,
        url,
        currentEngine,
      );
      if (cliSiteProfile.matchedSummary.length > 0) {
        downloadLogStore.append(
          jobId,
          "system",
          `Using site profile: ${cliSiteProfile.matchedSummary.join(", ")}`,
        );
      }

      let result: CliRunResult;
      try {
        result = await runNativeDownloaderCli({
          engine: currentEngine,
          bin,
          url,
          userRootAbs: resolvedTarget.rootAbs,
          outputDirAbs: resolvedTarget.absPath,
          ffmpegBin: CONFIG.FFMPEG_BIN,
          proxyUrl: selectedProxy?.url ?? null,
          extraArgs: cliSiteProfile.extraArgs,
          initialDownloadedItems,
          onSpawn: (child) => {
            execution.child = child;
            if (execution.cancelled || execution.interruptedByShutdown || workerShuttingDown) {
              terminateChildProcess(child);
            }
          },
          onProgress: (update) => {
            const isMilestone =
              update.totalItems !== undefined || update.title !== undefined;
            persistProgress(update, isMilestone);
          },
          onArchiveEntry: (entry) => {
            try {
              DownloadArchiveService.recordEntry(
                userId,
                entry.engine,
                entry.archiveKey,
                entry.relPath,
              );
            } catch (err: unknown) {
              log.warn(
                {
                  jobId,
                  userId,
                  engine: entry.engine,
                  err: err instanceof Error ? err.message : String(err),
                },
                "Failed to record download archive entry",
              );
            }
          },
          onLog: (stream, line) => {
            downloadLogStore.append(jobId, stream, line);
          },
        });
      } finally {
        cliSiteProfile.cleanup();
      }

      execution.child = null;

      if (result.progressPercent !== null) {
        latestProgress.progressPercent = result.progressPercent;
      }
      if (result.downloadedItems > 0 || latestProgress.downloadedItems !== undefined) {
        latestProgress.downloadedItems = Math.max(
          result.downloadedItems,
          latestProgress.downloadedItems ?? 0,
        );
      }
      if (result.totalItems !== null) {
        latestProgress.totalItems = result.totalItems;
      }
      if (result.title !== null) {
        latestProgress.title = result.title;
      }
      if (result.outputPath !== null) {
        latestProgress.outputPath = result.outputPath;
      }

      if (execution.interruptedByShutdown || workerShuttingDown) {
        await handleShutdownInterrupt(
          job.data,
          currentEngine,
          maxAttempts,
          latestProgress,
        );
        return;
      }

      if (execution.cancelled || isJobCancelledInDb(jobId)) {
        downloadLogStore.append(jobId, "system", "Download cancelled by user");
        downloadLogStore.markCompleted(jobId, DownloadStatus.CANCELLED);
        log.info({ jobId, userId, engine: currentEngine }, "Download job cancelled");
        return;
      }

      if (result.ok) {
        if (selectedProxy) {
          ProxyService.recordDownloadSuccess(userId, selectedProxy.id);
        }

        downloadLogStore.append(
          jobId,
          "system",
          `Completed with ${currentEngine} (${result.downloadedItems} file${
            result.downloadedItems === 1 ? "" : "s"
          })`,
        );
        downloadLogStore.markCompleted(jobId, DownloadStatus.COMPLETED);

        const completedAt = new Date();
        db.update(downloadJobs)
          .set({
            engine: currentEngine,
            status: DownloadStatus.COMPLETED,
            progressPercent: 100,
            downloadedItems: result.downloadedItems,
            ...(result.totalItems !== null ? { totalItems: result.totalItems } : {}),
            ...(result.title !== null ? { title: result.title } : {}),
            ...(result.outputPath !== null ? { outputPath: result.outputPath } : {}),
            errorMessage: null,
            completedAt,
            updatedAt: completedAt,
          })
          .where(eq(downloadJobs.id, jobId))
          .run();

        sseManager.sendToUser(userId, SseEventType.DOWNLOAD_COMPLETED, {
          jobId,
          userId,
          engine: currentEngine,
          status: DownloadStatus.COMPLETED,
          progressPercent: 100,
          downloadedItems: result.downloadedItems,
          totalItems: result.totalItems,
          title: result.title,
          outputPath: result.outputPath,
        });

        sseManager.sendToUser(userId, SseEventType.FILES_CHANGED, {
          userId,
          path: resolvedTarget.relPosix,
        });

        log.info(
          {
            jobId,
            userId,
            engine: currentEngine,
            downloadedItems: result.downloadedItems,
            outputPath: result.outputPath,
          },
          "Download job completed",
        );
        return;
      }

      if (i === 0) {
        primaryResult = result;
        chosenErrorResult = result;
      } else {
        if (!result.isUnsupportedUrl && !result.isSpawnError) {
          chosenErrorResult = result;
        } else if (primaryResult?.isSpawnError && !result.isSpawnError) {
          chosenErrorResult = result;
        }
      }

      const hasFallback = i + 1 < enginesToTry.length;
      if (hasFallback && (result.isUnsupportedUrl || result.isSpawnError)) {
        log.info(
          {
            jobId,
            failedEngine: currentEngine,
            nextEngine: enginesToTry[i + 1],
            reason: result.errorMessage,
          },
          "Falling back to alternate download engine",
        );
        continue;
      }

      break;
    }

    const finalErrorResult = chosenErrorResult ?? primaryResult;
    const errorMessage =
      finalErrorResult?.errorMessage ||
      `${lastAttemptedEngine} failed with an unknown error`;

    if (selectedProxy && isProxyFailureError(errorMessage)) {
      ProxyService.recordDownloadFailure(userId, selectedProxy.id, errorMessage);
    }

    const isPermanent = finalErrorResult?.isPermanentError ?? false;
    const shouldMarkFailed = isFinalAttempt || isPermanent;

    const progressPatch = buildProgressPatch(latestProgress);

    if (shouldMarkFailed) {
      downloadLogStore.append(jobId, "system", `Failed: ${errorMessage}`);
      downloadLogStore.markCompleted(jobId, DownloadStatus.FAILED);

      db.update(downloadJobs)
        .set({
          ...progressPatch,
          engine: lastAttemptedEngine,
          status: DownloadStatus.FAILED,
          errorMessage,
          updatedAt: new Date(),
        })
        .where(eq(downloadJobs.id, jobId))
        .run();

      sseManager.sendToUser(userId, SseEventType.DOWNLOAD_FAILED, {
        jobId,
        userId,
        engine: lastAttemptedEngine,
        status: DownloadStatus.FAILED,
        message: errorMessage,
      });
    } else {
      // Transient failure with retries left: move DB back to QUEUED while waiting in BullMQ backoff
      downloadLogStore.append(
        jobId,
        "system",
        `Attempt ${currentAttempt}/${maxAttempts} failed (${errorMessage}) — queued for retry`,
      );

      db.update(downloadJobs)
        .set({
          ...progressPatch,
          engine: lastAttemptedEngine,
          status: DownloadStatus.QUEUED,
          updatedAt: new Date(),
        })
        .where(eq(downloadJobs.id, jobId))
        .run();

      sseManager.sendToUser(userId, SseEventType.DOWNLOAD_QUEUED, {
        jobId,
        userId,
        engine: lastAttemptedEngine,
        status: DownloadStatus.QUEUED,
      });
    }

    log.warn(
      {
        jobId,
        userId,
        engine: lastAttemptedEngine,
        attempt: currentAttempt,
        maxAttempts,
        isPermanent,
        errorMessage,
      },
      "Native CLI download job failed",
    );

    if (isPermanent) {
      throw new UnrecoverableError(errorMessage);
    }
    throw new Error(errorMessage);
  } finally {
    if (activeExecutions.get(jobId) === execution) {
      activeExecutions.delete(jobId);
    }
    execution.resolveDone();
  }
}

function buildProgressPatch(
  progress?: CliProgressUpdate,
): Partial<typeof downloadJobs.$inferInsert> {
  if (!progress) return {};
  const patch: Partial<typeof downloadJobs.$inferInsert> = {};
  if (progress.progressPercent !== undefined) {
    patch.progressPercent = progress.progressPercent;
  }
  if (progress.downloadedItems !== undefined) {
    patch.downloadedItems = progress.downloadedItems;
  }
  if (progress.totalItems !== undefined) {
    patch.totalItems = progress.totalItems;
  }
  if (progress.title !== undefined) {
    patch.title = progress.title;
  }
  if (progress.outputPath !== undefined) {
    patch.outputPath = progress.outputPath;
  }
  return patch;
}

async function requeueJobForShutdownResume(
  data: DownloadQueueJobData,
  attempts: number,
): Promise<boolean> {
  if (shutdownRequeuedJobIds.has(data.jobId)) {
    return true;
  }
  shutdownRequeuedJobIds.add(data.jobId);
  try {
    const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const ok = await withTimeout(
      downloadQueue
        .add(`download:${data.engine}`, data, {
          jobId: `${data.jobId}:resume:${suffix}`,
          attempts,
        })
        .then(() => true)
        .catch((err: unknown) => {
          log.warn(
            {
              jobId: data.jobId,
              err: err instanceof Error ? err.message : String(err),
            },
            "Failed to re-enqueue download job for shutdown resume",
          );
          return false;
        }),
      SHUTDOWN_REQUEUE_TIMEOUT_MS,
      false,
    );
    if (!ok) {
      shutdownRequeuedJobIds.delete(data.jobId);
    }
    return ok;
  } catch {
    shutdownRequeuedJobIds.delete(data.jobId);
    return false;
  }
}

async function handleShutdownInterrupt(
  data: DownloadQueueJobData,
  engine: ConcreteDownloadEngine,
  maxAttempts: number,
  progress?: CliProgressUpdate,
): Promise<void> {
  const { jobId, userId } = data;
  downloadLogStore.append(
    jobId,
    "system",
    "Download paused due to server shutdown (re-queued for automatic resume)",
  );

  const patch: Partial<typeof downloadJobs.$inferInsert> = {
    ...buildProgressPatch(progress),
    engine,
    status: DownloadStatus.QUEUED,
    updatedAt: new Date(),
  };

  db.update(downloadJobs)
    .set(patch)
    .where(
      and(
        eq(downloadJobs.id, jobId),
        ne(downloadJobs.status, DownloadStatus.CANCELLED),
        ne(downloadJobs.status, DownloadStatus.COMPLETED),
      ),
    )
    .run();

  const requeued = await requeueJobForShutdownResume(data, maxAttempts);
  log.info(
    { jobId, userId, engine, requeued, downloadedItems: progress?.downloadedItems },
    "Paused download job for graceful shutdown",
  );
}

export function startDownloadWorker(concurrency = 2): Worker<DownloadQueueJobData> {
  workerShuttingDown = false;
  shutdownRequeuedJobIds.clear();
  workerRedisConnection = createRedisConnection("download-worker");

  const worker = new Worker<DownloadQueueJobData>(
    DOWNLOAD_PROCESSING_QUEUE,
    processDownloadJob,
    {
      connection: workerRedisConnection,
      prefix: CONFIG.BULLMQ_PREFIX,
      concurrency: Math.max(1, Math.min(16, Math.floor(concurrency))),
      lockDuration: 60_000,
      stalledInterval: 30_000,
      maxStalledCount: 5,
    },
  );

  worker.on("ready", () => {
    if (!workerShuttingDown) {
      void reconcileDownloadJobsOnStartup();
    }
  });

  worker.on("error", (err) => {
    log.error({ err: err.message }, "Download BullMQ worker error");
  });

  worker.on("stalled", (bullMqJobId) => {
    log.warn(
      { jobId: bullMqJobId },
      "Download BullMQ job stalled and will be recovered",
    );
    const downloadId = String(bullMqJobId).split(":")[0];
    if (!downloadId || activeExecutions.has(downloadId)) return;
    db.update(downloadJobs)
      .set({ status: DownloadStatus.QUEUED, updatedAt: new Date() })
      .where(
        and(
          eq(downloadJobs.id, downloadId),
          eq(downloadJobs.status, DownloadStatus.RUNNING),
        ),
      )
      .run();
  });

  worker.on("failed", (job, err) => {
    log.warn(
      { jobId: job?.id, err: err.message },
      "Download BullMQ job failed",
    );

    const jobId = job?.data?.jobId ?? (job?.id ? String(job.id) : null);
    if (!jobId) return;

    const maxAttempts = job?.opts?.attempts ?? 1;
    const isFinalFailure =
      !job ||
      err instanceof UnrecoverableError ||
      job.attemptsMade >= maxAttempts ||
      /stalled/i.test(err.message);

    if (!isFinalFailure || activeExecutions.has(jobId)) return;

    const row = db
      .select({
        status: downloadJobs.status,
        userId: downloadJobs.userId,
        engine: downloadJobs.engine,
      })
      .from(downloadJobs)
      .where(eq(downloadJobs.id, jobId))
      .get();

    if (
      row &&
      (row.status === DownloadStatus.QUEUED ||
        row.status === DownloadStatus.RUNNING)
    ) {
      const errorMessage = err.message || "Download job failed in queue worker";
      db.update(downloadJobs)
        .set({
          status: DownloadStatus.FAILED,
          errorMessage,
          updatedAt: new Date(),
        })
        .where(eq(downloadJobs.id, jobId))
        .run();

      downloadLogStore.append(jobId, "system", `Failed: ${errorMessage}`);
      downloadLogStore.markCompleted(jobId, DownloadStatus.FAILED);

      sseManager.sendToUser(row.userId, SseEventType.DOWNLOAD_FAILED, {
        jobId,
        userId: row.userId,
        engine: row.engine,
        status: DownloadStatus.FAILED,
        message: errorMessage,
      });
    }
  });

  activeWorker = worker;
  return worker;
}

export async function closeDownloadWorker(): Promise<void> {
  workerShuttingDown = true;
  // Pause local worker first so it stops pulling new jobs (including :resume: jobs) before active jobs are interrupted
  if (activeWorker) {
    await withTimeout(
      activeWorker.pause(true).catch(() => {}),
      2000,
      undefined,
    );
  }
  interruptActiveDownloadsForShutdown();
  if (activeWorker) {
    const closedCleanly = await withTimeout(
      activeWorker
        .close()
        .then(() => true)
        .catch(() => false),
      8000,
      false,
    );
    if (!closedCleanly) {
      await withTimeout(
        activeWorker.close(true).catch(() => {}),
        2000,
        undefined,
      );
    }
    activeWorker = null;
  }
  if (workerRedisConnection) {
    await withTimeout(
      workerRedisConnection.quit().catch(() => {}),
      2000,
      undefined,
    );
    workerRedisConnection = null;
  }
}

/**
 * Reconciles SQLite download_jobs with BullMQ on startup (and when Redis reconnects):
 * 1. Removes orphaned waiting/delayed/prioritized BullMQ jobs whose DB rows were deleted, cancelled, or completed.
 * 2. Recovers DB rows left stuck in RUNNING/QUEUED after a pod restart or Redis flush.
 */
export function reconcileDownloadJobsOnStartup(): Promise<{
  removedOrphans: number;
  requeuedJobs: number;
}> {
  if (reconcileInFlight) {
    return reconcileInFlight;
  }

  reconcileInFlight = runDownloadJobsReconciliation().finally(() => {
    reconcileInFlight = null;
  });
  return reconcileInFlight;
}

async function runDownloadJobsReconciliation(): Promise<{
  removedOrphans: number;
  requeuedJobs: number;
}> {
  if (workerShuttingDown) {
    return { removedOrphans: 0, requeuedJobs: 0 };
  }
  let removedOrphans = 0;
  let requeuedJobs = 0;

  try {
    await downloadQueue.waitUntilReady();

    const [queuedJobs, activeJobs] = await Promise.all([
      listAllQueueJobs(["waiting", "paused", "delayed", "prioritized"]),
      listAllQueueJobs(["active"]),
    ]);

    const liveQueueDownloadIds = new Set<string>();

    for (const qJob of queuedJobs) {
      const downloadId = String(qJob.data?.jobId ?? qJob.id ?? "");
      if (!downloadId) continue;

      const row = db
        .select({ status: downloadJobs.status })
        .from(downloadJobs)
        .where(eq(downloadJobs.id, downloadId))
        .get();

      if (
        !row ||
        row.status === DownloadStatus.CANCELLED ||
        row.status === DownloadStatus.COMPLETED
      ) {
        await qJob.remove().catch(() => {});
        removedOrphans++;
      } else {
        liveQueueDownloadIds.add(downloadId);
      }
    }

    const activeDownloadIds = new Set<string>();
    for (const qJob of activeJobs) {
      const downloadId = String(qJob.data?.jobId ?? qJob.id ?? "");
      if (downloadId) {
        liveQueueDownloadIds.add(downloadId);
        activeDownloadIds.add(downloadId);
      }
    }

    const pendingDbRows = db
      .select()
      .from(downloadJobs)
      .where(
        inArray(downloadJobs.status, [
          DownloadStatus.QUEUED,
          DownloadStatus.RUNNING,
        ]),
      )
      .all();

    if (pendingDbRows.length > 0) {
      const settings = await SettingsService.getSettings();
      const attempts = Math.max(1, settings.maxRetriesPerJob + 1);

      for (const row of pendingDbRows) {
        if (activeExecutions.has(row.id)) continue;

        if (liveQueueDownloadIds.has(row.id)) {
          if (row.status === DownloadStatus.RUNNING && !activeDownloadIds.has(row.id)) {
            db.update(downloadJobs)
              .set({ status: DownloadStatus.QUEUED, updatedAt: new Date() })
              .where(eq(downloadJobs.id, row.id))
              .run();
          }
          continue;
        }

        // Remove any stale completed/failed BullMQ record before re-enqueueing
        await removeBullMqJobsForDownload(row.id);

        if (row.status === DownloadStatus.RUNNING) {
          db.update(downloadJobs)
            .set({ status: DownloadStatus.QUEUED, updatedAt: new Date() })
            .where(eq(downloadJobs.id, row.id))
            .run();
        }

        await downloadQueue.add(
          `download:${row.engine}`,
          {
            jobId: row.id,
            userId: row.userId,
            url: row.url,
            engine: row.engine,
            targetSubPath: row.targetSubPath,
          },
          { jobId: `${row.id}:recover:${Date.now()}`, attempts },
        );
        requeuedJobs++;
      }
    }

    if (removedOrphans > 0 || requeuedJobs > 0) {
      log.info(
        { removedOrphans, requeuedJobs },
        "Reconciled download jobs with BullMQ on startup",
      );
    }
  } catch (err) {
    log.warn(
      { err: err instanceof Error ? err.message : String(err) },
      "Skipped startup download queue reconciliation (Redis may be offline)",
    );
  }

  return { removedOrphans, requeuedJobs };
}
