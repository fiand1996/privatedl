import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { eq } from "drizzle-orm";
import {
  DownloadEngine,
  DownloadStatus,
  SystemQueueAction,
  SystemQueueId,
} from "@repo/contracts";

const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "privatedl-e2e-queue-"));
const dbPath = path.join(tempRoot, "test.db");
const downloadsDir = path.join(tempRoot, "downloads");
const binDir = path.join(tempRoot, "bin");
fs.mkdirSync(binDir, { recursive: true });

const isolatedPrefix = `privatedl-e2e-${crypto.randomUUID().slice(0, 8)}`;

process.env.NODE_ENV = "test";
process.env.DATABASE_URL = dbPath;
process.env.DOWNLOADS_DIR = downloadsDir;
process.env.BULLMQ_PREFIX = isolatedPrefix;
process.env.JWT_SECRET = "test_secret_key_for_privatedl_queue_sse_12345";

const { CONFIG } = await import("../src/common/config/index.js");
const { db, runMigrations, sqlite } = await import("../src/common/db/index.js");
const { downloadQueue, getRedisConnection } = await import(
  "../src/common/queue/index.js"
);
const { withTimeout } = await import("../src/common/utils/async.utils.js");
const { default: app } = await import("../src/app.js");
const { downloadJobs } = await import(
  "../src/features/downloads/schema/download.schema.js"
);
const { DownloadService } = await import(
  "../src/features/downloads/service/download.service.js"
);
const { downloadLogStore } = await import(
  "../src/features/downloads/workers/download-log-store.js"
);
const {
  closeDownloadWorker,
  reconcileDownloadJobsOnStartup,
  startDownloadWorker,
} = await import("../src/features/downloads/workers/download.worker.js");
const { FilesService } = await import(
  "../src/features/files/service/files.service.js"
);
const { HealthService } = await import(
  "../src/features/health/service/health.service.js"
);

runMigrations();

const server = http.createServer(app);
await new Promise<void>((resolve) => {
  server.listen(0, "127.0.0.1", () => resolve());
});
const address = server.address();
assert.ok(address && typeof address === "object");
const baseUrl = `http://127.0.0.1:${address.port}/api/v1`;

function createMockBinary(name: string, jsBody: string): string {
  const scriptPath = path.join(binDir, name);
  fs.writeFileSync(scriptPath, `#!${process.execPath}\n${jsBody}\n`, {
    mode: 0o755,
  });
  return scriptPath;
}

async function waitUntil(
  predicate: () => boolean | Promise<boolean>,
  timeoutMs = 8000,
  pollMs = 40,
): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await predicate()) return true;
    await new Promise((r) => setTimeout(r, pollMs));
  }
  return false;
}

async function isRedisAvailable(): Promise<boolean> {
  const redis = getRedisConnection();
  try {
    if (redis.status === "wait") {
      await withTimeout(redis.connect().catch(() => {}), 1500, undefined);
    }
    const pong = await withTimeout(redis.ping().catch(() => null), 1500, null);
    return pong === "PONG";
  } catch {
    return false;
  }
}

async function cleanupIsolatedRedisKeys(): Promise<void> {
  try {
    const redis = getRedisConnection();
    const pong = await withTimeout(redis.ping().catch(() => null), 1000, null);
    if (pong !== "PONG") return;
    let cursor = "0";
    do {
      const [nextCursor, keys] = await redis.scan(
        cursor,
        "MATCH",
        `${isolatedPrefix}:*`,
        "COUNT",
        200,
      );
      cursor = nextCursor;
      if (keys.length > 0) {
        await redis.del(...keys);
      }
    } while (cursor !== "0");
  } catch {
    // ignore cleanup errors when Redis is unavailable
  }
}

// Register initial admin user for HTTP & service tests
const regRes = await fetch(`${baseUrl}/auth/register`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({
    username: "e2eadmin",
    password: "Password123!",
    email: "e2e@privatedl.local",
  }),
});
assert.equal(regRes.status, 201);
const regPayload = (await regRes.json()) as {
  data: { token: string; user: { id: string } };
};
const adminToken = regPayload.data.token;
const adminUserId = regPayload.data.user.id;

const redisReachable = await isRedisAvailable();

test.after(async () => {
  await closeDownloadWorker();
  await cleanupIsolatedRedisKeys();
  await withTimeout(downloadQueue.close().catch(() => {}), 1500, undefined);
  try {
    const redis = getRedisConnection();
    const ok = await withTimeout(
      redis
        .quit()
        .then(() => true)
        .catch(() => false),
      1500,
      false,
    );
    if (!ok) redis.disconnect();
  } catch {
    // ignore
  }
  await new Promise<void>((resolve) => server.close(() => resolve()));
  sqlite.close();
  fs.rmSync(tempRoot, { recursive: true, force: true });
});

test("HTTP SSE GET /downloads/:id/logs/stream streams live logs, emits event: end on completion, and closes cleanly", async () => {
  const jobId = crypto.randomUUID();
  const now = new Date();
  db.insert(downloadJobs)
    .values({
      id: jobId,
      userId: adminUserId,
      url: "https://example.com/live-log-test",
      engine: DownloadEngine.YTDLP,
      status: DownloadStatus.RUNNING,
      targetSubPath: "",
      createdAt: now,
      updatedAt: now,
    })
    .run();

  downloadLogStore.append(jobId, "system", "Starting test download");

  const res = await fetch(
    `${baseUrl}/downloads/${jobId}/logs/stream?token=${encodeURIComponent(adminToken)}`,
  );
  assert.equal(res.status, 200);
  assert.ok(
    res.headers.get("content-type")?.includes("text/event-stream"),
    "should respond with text/event-stream",
  );
  assert.ok(res.body, "SSE response should have a readable stream body");

  // Push a live log line and complete the job shortly after opening the SSE stream
  setTimeout(() => {
    downloadLogStore.append(jobId, "stdout", "[download] 50.0% of 10.00MiB");
    setTimeout(() => {
      downloadLogStore.markCompleted(jobId, DownloadStatus.COMPLETED);
    }, 60);
  }, 60);

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let fullText = "";
  const streamFinished = await withTimeout(
    (async () => {
      while (true) {
        const { value, done } = await reader.read();
        if (done) return true;
        fullText += decoder.decode(value, { stream: true });
      }
    })(),
    4000,
    false,
  );

  assert.equal(
    streamFinished,
    true,
    "SSE stream should close automatically after markCompleted",
  );
  assert.match(fullText, /event: snapshot/);
  assert.match(fullText, /Starting test download/);
  assert.match(fullText, /event: log/);
  assert.match(fullText, /50\.0% of 10\.00MiB/);
  assert.match(fullText, /event: end\ndata: \{"status":"completed"\}/);

  db.delete(downloadJobs).where(eq(downloadJobs.id, jobId)).run();
  downloadLogStore.clear(jobId);
});

test(
  "Live Redis/BullMQ E2E: paused queue counts, startup reconciliation, and cancel removal work on real Redis",
  { skip: !redisReachable },
  async () => {
    await downloadQueue.waitUntilReady();
    await downloadQueue.pause();

    try {
      const enqueued = await DownloadService.enqueue(adminUserId, {
        urls: ["https://example.com/paused-e2e"],
        engine: DownloadEngine.YTDLP,
        targetSubPath: "",
      });
      assert.equal(enqueued.queuedCount, 1);
      const jobId = enqueued.jobs[0]!.id;

      // 1. HealthService.getJobsOverview must report paused=true and waiting=1 (combining wait + paused)
      const overviewPaused = await HealthService.getJobsOverview();
      assert.equal(overviewPaused.queues[0]!.paused, true);
      assert.equal(overviewPaused.queues[0]!.counts.waiting, 1);

      // 2. Startup reconciliation must NOT duplicate the paused job
      const reconciled = await reconcileDownloadJobsOnStartup();
      assert.equal(reconciled.requeuedJobs, 0);
      const overviewAfterReconcile = await HealthService.getJobsOverview();
      assert.equal(overviewAfterReconcile.queues[0]!.counts.waiting, 1);

      // 3. Cancelling must remove the job from Redis's :paused list
      await DownloadService.cancel(adminUserId, jobId);
      const overviewAfterCancel = await HealthService.getJobsOverview();
      assert.equal(overviewAfterCancel.queues[0]!.counts.waiting, 0);

      db.delete(downloadJobs).where(eq(downloadJobs.id, jobId)).run();
    } finally {
      await downloadQueue.resume();
    }
  },
);

test(
  "Live Redis/BullMQ E2E: graceful shutdown interrupts multi-file gallery-dl job and new worker resumes to completion",
  { skip: !redisReachable },
  async () => {
    const userRoot = FilesService.ensureUserRootDir(adminUserId);
    const galleryDir = path.join(userRoot, "E2eGallery");
    fs.mkdirSync(galleryDir, { recursive: true });
    const f1 = path.join(galleryDir, "01.jpg");
    const f2 = path.join(galleryDir, "02.jpg");
    const f3 = path.join(galleryDir, "03.jpg");
    const f4 = path.join(galleryDir, "04.jpg");

    const resumableGdl = createMockBinary(
      "gallery-dl-e2e-resumable",
      `
        const fs = require("fs");
        const files = ${JSON.stringify([f1, f2, f3, f4])};
        const alreadyHaveFirstTwo = fs.existsSync(files[0]) && fs.existsSync(files[1]);
        if (!alreadyHaveFirstTwo) {
          fs.writeFileSync(files[0], "img1");
          process.stdout.write(files[0] + "\\n");
          fs.writeFileSync(files[1], "img2");
          process.stdout.write(files[1] + "\\n");
          process.on("SIGTERM", () => {
            setTimeout(() => process.exit(143), 20);
          });
          setInterval(() => {}, 1000);
        } else {
          process.stdout.write("# " + files[0] + "\\n");
          process.stdout.write("# " + files[1] + "\\n");
          fs.writeFileSync(files[2], "img3");
          process.stdout.write(files[2] + "\\n");
          fs.writeFileSync(files[3], "img4");
          process.stdout.write(files[3] + "\\n");
          process.exit(0);
        }
      `,
    );

    const prevGdl = CONFIG.GALLERYDL_BIN;
    CONFIG.GALLERYDL_BIN = resumableGdl;

    try {
      // Worker #1 starts and picks up the job
      startDownloadWorker(2);
      const enqueued = await DownloadService.enqueue(adminUserId, {
        urls: ["https://pixiv.net/artworks/999001"],
        engine: DownloadEngine.GALLERYDL,
        targetSubPath: "",
      });
      const jobId = enqueued.jobs[0]!.id;

      const downloadedFirstTwo = await waitUntil(() => {
        if (!fs.existsSync(f1) || !fs.existsSync(f2)) return false;
        const logs = downloadLogStore.getSnapshot(jobId);
        return logs.some((entry) => entry.text.includes("02.jpg"));
      }, 15_000);
      assert.equal(downloadedFirstTwo, true, "first two files should be written and observed before shutdown");

      // Simulate rollout deploy SIGTERM -> graceful worker shutdown
      await closeDownloadWorker();

      const pausedRow = db
        .select()
        .from(downloadJobs)
        .where(eq(downloadJobs.id, jobId))
        .get()!;
      assert.equal(pausedRow.status, DownloadStatus.QUEUED);
      assert.equal(pausedRow.downloadedItems, 2);

      const midOverview = await HealthService.getJobsOverview();
      assert.equal(
        midOverview.queues[0]!.counts.waiting,
        1,
        "interrupted job must be re-queued in Redis waiting list for immediate resume",
      );

      // Worker #2 boots up (simulating new container) and automatically resumes the :resume: job
      startDownloadWorker(2);
      const completed = await waitUntil(() => {
        const r = db
          .select({ status: downloadJobs.status })
          .from(downloadJobs)
          .where(eq(downloadJobs.id, jobId))
          .get();
        return r?.status === DownloadStatus.COMPLETED;
      }, 15_000);
      assert.equal(completed, true, "new worker should automatically resume and complete job");

      const finalRow = db
        .select()
        .from(downloadJobs)
        .where(eq(downloadJobs.id, jobId))
        .get()!;
      assert.equal(finalRow.status, DownloadStatus.COMPLETED);
      assert.equal(finalRow.downloadedItems, 4);
      assert.equal(finalRow.outputPath, "E2eGallery/04.jpg");
      assert.equal(fs.existsSync(f3), true);
      assert.equal(fs.existsSync(f4), true);

      await closeDownloadWorker();
      db.delete(downloadJobs).where(eq(downloadJobs.id, jobId)).run();
    } finally {
      await closeDownloadWorker();
      CONFIG.GALLERYDL_BIN = prevGdl;
    }
  },
);

test(
  "Live Redis/BullMQ E2E: HealthService RETRY_FAILED cleans stale failed job without reviving already RUNNING download",
  { skip: !redisReachable },
  async () => {
    const failingBin = createMockBinary(
      "yt-dlp-e2e-404",
      `
        process.stderr.write("ERROR: HTTP Error 404: Not Found\\n");
        process.exit(1);
      `,
    );
    const prevYt = CONFIG.YTDLP_BIN;
    CONFIG.YTDLP_BIN = failingBin;

    try {
      startDownloadWorker(2);
      const enqueued = await DownloadService.enqueue(adminUserId, {
        urls: ["https://example.com/permanent-404-e2e"],
        engine: DownloadEngine.YTDLP,
        targetSubPath: "",
      });
      const jobId = enqueued.jobs[0]!.id;

      const markedFailed = await waitUntil(async () => {
        const r = db
          .select({ status: downloadJobs.status })
          .from(downloadJobs)
          .where(eq(downloadJobs.id, jobId))
          .get();
        if (r?.status !== DownloadStatus.FAILED) return false;
        const overview = await HealthService.getJobsOverview();
        return overview.queues[0]!.counts.failed === 1;
      }, 15_000);
      assert.equal(markedFailed, true, "permanent 404 job should land in FAILED in DB and Redis");
      await closeDownloadWorker();

      // Simulate user having already retried the job so DB status is RUNNING while old failed entry lingers in Redis
      db.update(downloadJobs)
        .set({ status: DownloadStatus.RUNNING, errorMessage: null })
        .where(eq(downloadJobs.id, jobId))
        .run();

      const actionResult = await HealthService.runQueueAction(
        SystemQueueId.DOWNLOAD,
        SystemQueueAction.RETRY_FAILED,
      );
      assert.equal(actionResult.affectedCount, 0);
      assert.equal(actionResult.queue.counts.failed, 0);

      const afterRow = db
        .select({ status: downloadJobs.status })
        .from(downloadJobs)
        .where(eq(downloadJobs.id, jobId))
        .get()!;
      assert.equal(afterRow.status, DownloadStatus.RUNNING);

      db.delete(downloadJobs).where(eq(downloadJobs.id, jobId)).run();
    } finally {
      await closeDownloadWorker();
      CONFIG.YTDLP_BIN = prevYt;
    }
  },
);
