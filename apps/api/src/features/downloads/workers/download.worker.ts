import fs from "node:fs";
import type { ChildProcess } from "node:child_process";
import { UnrecoverableError, Worker, type Job } from "bullmq";
import { eq, inArray } from "drizzle-orm";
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
import { FilesService } from "../../files/service/files.service.js";
import { SiteProfileService } from "../../site-profiles/service/site-profile.service.js";
import { ProxyService } from "../../proxies/service/proxy.service.js";
import { SettingsService } from "../../settings/service/settings.service.js";
import { downloadJobs } from "../schema/download.schema.js";
import { DownloadArchiveService } from "../service/download-archive.service.js";
import {
  chooseEngineOrder,
  isProxyFailureError,
  runNativeDownloaderCli,
  type CliProgressUpdate,
  type CliRunResult,
  type ConcreteDownloadEngine,
} from "./cli-runner.js";
import { downloadLogStore } from "./download-log-store.js";

const log = createScopedLogger("DownloadWorker");

const PROGRESS_THROTTLE_MS = 500;
const KILL_GRACE_PERIOD_MS = 5000;

export interface DownloadQueueJobData {
  jobId: string;
  userId: string;
  url: string;
  engine: DownloadEngine;
  targetSubPath: string;
}

interface ActiveExecution {
  child: ChildProcess | null;
  cancelled: boolean;
  interruptedByShutdown: boolean;
  done: Promise<void>;
  resolveDone: () => void;
}

let activeWorker: Worker<DownloadQueueJobData> | null = null;
let workerRedisConnection: Redis | null = null;
let workerShuttingDown = false;

const activeExecutions = new Map<string, ActiveExecution>();
const preSpawnCancelledJobIds = new Set<string>();

export function setDownloadWorkerConcurrency(concurrency: number): void {
  if (activeWorker) {
    activeWorker.concurrency = Math.max(1, Math.min(16, Math.floor(concurrency)));
  }
}

export function clearCancelledDownloadFlag(jobId: string): void {
  preSpawnCancelledJobIds.delete(jobId);
}

function terminateChildProcess(child: ChildProcess): void {
  try {
    child.kill("SIGTERM");
  } catch {
    // process may have already exited
  }

  const killTimer = setTimeout(() => {
    if (child.exitCode === null && child.signalCode === null) {
      try {
        child.kill("SIGKILL");
      } catch {
        // ignore
      }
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
    preSpawnCancelledJobIds.add(jobId);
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

    const candidates = await downloadQueue.getJobs(
      ["waiting", "delayed", "prioritized", "failed", "completed"],
      0,
      500,
    );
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
    preSpawnCancelledJobIds.has(jobId) ||
    !existingJob ||
    existingJob.status === DownloadStatus.CANCELLED ||
    existingJob.status === DownloadStatus.COMPLETED
  ) {
    preSpawnCancelledJobIds.delete(jobId);
    log.info({ jobId, userId }, "Skipping download job because it was cancelled, completed, or deleted");
    return;
  }

  if (workerShuttingDown) {
    return;
  }

  let resolveDone!: () => void;
  const done = new Promise<void>((resolve) => {
    resolveDone = resolve;
  });

  const execution: ActiveExecution = {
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

    try {
      DownloadArchiveService.reconcileWithDisk(userId);
    } catch (err: unknown) {
      log.warn(
        { jobId, userId, err: err instanceof Error ? err.message : String(err) },
        "Failed to reconcile download archive with disk",
      );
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

    db.update(downloadJobs)
      .set({
        status: DownloadStatus.RUNNING,
        errorMessage: null,
        updatedAt: new Date(),
      })
      .where(eq(downloadJobs.id, jobId))
      .run();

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

    for (let i = 0; i < enginesToTry.length; i++) {
      const currentEngine = enginesToTry[i]!;
      lastAttemptedEngine = currentEngine;

      if (execution.interruptedByShutdown || workerShuttingDown) {
        handleShutdownInterrupt(jobId, userId, currentEngine);
        return;
      }

      if (execution.cancelled || isJobCancelledInDb(jobId)) {
        downloadLogStore.append(jobId, "system", "Download cancelled by user");
        downloadLogStore.markCompleted(jobId);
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

      if (execution.interruptedByShutdown || workerShuttingDown) {
        handleShutdownInterrupt(jobId, userId, currentEngine);
        return;
      }

      if (execution.cancelled || isJobCancelledInDb(jobId)) {
        downloadLogStore.append(jobId, "system", "Download cancelled by user");
        downloadLogStore.markCompleted(jobId);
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
        downloadLogStore.markCompleted(jobId);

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

    if (shouldMarkFailed) {
      downloadLogStore.append(jobId, "system", `Failed: ${errorMessage}`);
      downloadLogStore.markCompleted(jobId);

      db.update(downloadJobs)
        .set({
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

function handleShutdownInterrupt(
  jobId: string,
  userId: string,
  engine: ConcreteDownloadEngine,
): void {
  downloadLogStore.append(
    jobId,
    "system",
    "Download paused due to server shutdown (will resume automatically on restart)",
  );
  db.update(downloadJobs)
    .set({
      engine,
      status: DownloadStatus.QUEUED,
      updatedAt: new Date(),
    })
    .where(eq(downloadJobs.id, jobId))
    .run();
  log.info({ jobId, userId, engine }, "Paused download job for graceful shutdown");
}

export function startDownloadWorker(concurrency = 2): Worker<DownloadQueueJobData> {
  workerShuttingDown = false;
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
      maxStalledCount: 2,
    },
  );

  worker.on("error", (err) => {
    log.error({ err: err.message }, "Download BullMQ worker error");
  });

  worker.on("stalled", (jobId) => {
    log.warn({ jobId }, "Download BullMQ job stalled and will be recovered");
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

    if (!isFinalFailure) return;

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
      downloadLogStore.markCompleted(jobId);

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
  interruptActiveDownloadsForShutdown();
  if (activeWorker) {
    try {
      await activeWorker.close();
    } catch {
      // ignore close errors during shutdown
    }
    activeWorker = null;
  }
  if (workerRedisConnection) {
    try {
      await workerRedisConnection.quit();
    } catch {
      // ignore quit errors
    }
    workerRedisConnection = null;
  }
}

/**
 * Reconciles SQLite download_jobs with BullMQ on startup:
 * 1. Removes orphaned waiting/delayed/paused BullMQ jobs whose DB rows were deleted, cancelled, or completed.
 * 2. Recovers DB rows left stuck in RUNNING/QUEUED after a pod restart or Redis flush.
 */
export async function reconcileDownloadJobsOnStartup(): Promise<{
  removedOrphans: number;
  requeuedJobs: number;
}> {
  let removedOrphans = 0;
  let requeuedJobs = 0;

  try {
    await downloadQueue.waitUntilReady();

    const [queuedJobs, activeJobs] = await Promise.all([
      downloadQueue.getJobs(["waiting", "delayed", "prioritized"], 0, 500),
      downloadQueue.getJobs(["active"], 0, 100),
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
