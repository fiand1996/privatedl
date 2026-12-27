import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { eq } from "drizzle-orm";
import Database from "better-sqlite3";
import { UnrecoverableError } from "bullmq";
import {
  BrowserProfile,
  DownloadEngine,
  DownloadStatus,
  MoveConflictStrategy,
  ProxyHealthStatus,
  ProxyRotationStrategy,
  SiteAuthMethod,
  SiteProxyPolicy,
  UserRole,
  UserStatus,
  VideoQualityPreset,
} from "@repo/contracts";

const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "privatedl-worker-test-"));
const dbPath = path.join(tempRoot, "test.db");
const downloadsDir = path.join(tempRoot, "downloads");
const binDir = path.join(tempRoot, "bin");
fs.mkdirSync(binDir, { recursive: true });

process.env.NODE_ENV = "test";
process.env.DATABASE_URL = dbPath;
process.env.DOWNLOADS_DIR = downloadsDir;
process.env.JWT_SECRET = "test_secret_key_for_privatedl_worker_12345";

const { CONFIG } = await import("../src/common/config/index.js");
const { downloadQueue } = await import("../src/common/queue/index.js");
const { db, runMigrations, sqlite } = await import("../src/common/db/index.js");
const { users } = await import("../src/features/auth/schema/auth.schema.js");
const { downloadArchiveEntries, downloadJobs } = await import(
  "../src/features/downloads/schema/download.schema.js"
);
const {
  DownloadArchiveService,
  GALLERYDL_ARCHIVE_FILENAME,
  YTDLP_ARCHIVE_FILENAME,
} = await import(
  "../src/features/downloads/service/download-archive.service.js"
);
const { FilesService } = await import(
  "../src/features/files/service/files.service.js"
);
const {
  ARCHIVE_MARKER_PREFIX,
  buildCliArgs,
  chooseEngineOrder,
  extractBinaryErrorMessage,
  isPermanentBinaryError,
  parseGalleryDlLine,
  parseYtDlpLine,
  runNativeDownloaderCli,
} = await import("../src/features/downloads/workers/cli-runner.js");
const {
  ProxyService,
  parseProbeExitIp,
  resetProxyRotationCursor,
  setProxyProbeForTests,
} = await import("../src/features/proxies/service/proxy.service.js");
const { proxies } = await import(
  "../src/features/proxies/schema/proxy.schema.js"
);
const {
  cancelActiveDownload,
  clearCancelledDownloadFlag,
  getPreSpawnCancelledCount,
  interruptActiveDownloadsForShutdown,
  processDownloadJob,
  reconcileDownloadJobsOnStartup,
  removeBullMqJobsForDownload,
  resetWorkerShutdownState,
} = await import("../src/features/downloads/workers/download.worker.js");
const { DownloadService } = await import(
  "../src/features/downloads/service/download.service.js"
);
const { downloadLogStore, sanitizeCliLogLine } = await import(
  "../src/features/downloads/workers/download-log-store.js"
);
const { SiteProfileService } = await import(
  "../src/features/site-profiles/service/site-profile.service.js"
);
const { decryptSiteAuthPayload, encryptSiteAuthPayload } = await import(
  "../src/features/site-profiles/service/site-profile-crypto.js"
);
const { extractPixivCode } = await import(
  "../src/features/site-profiles/service/pixiv-oauth.service.js"
);
const {
  DEFAULT_SITE_PROFILE_OPTIONS,
  mapSiteOptionsToGalleryDl,
  mapSiteOptionsToYtDlp,
} = await import(
  "../src/features/site-profiles/service/site-options-mapper.js"
);

runMigrations();

const testUserId = crypto.randomUUID();
db.insert(users)
  .values({
    id: testUserId,
    username: "worker-tester",
    passwordHash: "hash",
    role: UserRole.USER,
    status: UserStatus.ACTIVE,
    createdAt: new Date(),
  })
  .run();

function createMockBinary(name: string, jsBody: string): string {
  const scriptPath = path.join(binDir, name);
  const content = `#!${process.execPath}\n${jsBody}\n`;
  fs.writeFileSync(scriptPath, content, { mode: 0o755 });
  return scriptPath;
}

function insertJob(url: string, engine: DownloadEngine = DownloadEngine.YTDLP): string {
  const id = crypto.randomUUID();
  const now = new Date();
  db.insert(downloadJobs)
    .values({
      id,
      userId: testUserId,
      url,
      engine,
      status: DownloadStatus.QUEUED,
      targetSubPath: "",
      createdAt: now,
      updatedAt: now,
    })
    .run();
  return id;
}

test.after(() => {
  sqlite.close();
  fs.rmSync(tempRoot, { recursive: true, force: true });
});

test("extractBinaryErrorMessage extracts yt-dlp ERROR lines and strips ANSI codes", () => {
  const msg = extractBinaryErrorMessage(
    DownloadEngine.YTDLP,
    [
      "WARNING: [youtube] Falling back to generic extractor",
      "\u001b[0;31mERROR:\u001b[0m [youtube] dQw4w9WgXcQ: Video unavailable",
    ],
    [],
    1,
    null,
  );
  assert.equal(msg, "[youtube] dQw4w9WgXcQ: Video unavailable");
});

test("extractBinaryErrorMessage extracts gallery-dl [extractor][error] lines", () => {
  const msg = extractBinaryErrorMessage(
    DownloadEngine.GALLERYDL,
    [
      "[pixiv][warning] Rate limit approaching",
      "[pixiv][error] HttpError: '404 Not Found' for 'https://www.pixiv.net/artworks/999'",
    ],
    [],
    1,
    null,
  );
  assert.equal(
    msg,
    "[pixiv][error] HttpError: '404 Not Found' for 'https://www.pixiv.net/artworks/999'",
  );
});

test("extractBinaryErrorMessage falls back to exit code when stderr/stdout are empty", () => {
  const msg = extractBinaryErrorMessage(DownloadEngine.YTDLP, [], [], 2, null);
  assert.equal(msg, "yt-dlp exited with code 2");
});

test("chooseEngineOrder prefers gallery-dl for gallery hosts and yt-dlp otherwise in AUTO mode", () => {
  assert.deepEqual(
    chooseEngineOrder(DownloadEngine.AUTO, "https://www.pixiv.net/artworks/12345"),
    [DownloadEngine.GALLERYDL, DownloadEngine.YTDLP],
  );
  assert.deepEqual(
    chooseEngineOrder(DownloadEngine.AUTO, "https://www.youtube.com/watch?v=abc"),
    [DownloadEngine.YTDLP, DownloadEngine.GALLERYDL],
  );
  assert.deepEqual(
    chooseEngineOrder(DownloadEngine.GALLERYDL, "https://www.youtube.com/watch?v=abc"),
    [DownloadEngine.GALLERYDL],
  );
});

test("parseYtDlpLine and parseGalleryDlLine parse progress and output paths", () => {
  const userRoot = path.join(downloadsDir, testUserId);
  const ytState = {
    downloadedItems: 0,
    totalItems: null as number | null,
    progressPercent: null as number | null,
    title: null as string | null,
    outputPath: null as string | null,
  };

  parseYtDlpLine(`[download] Destination: ${path.join(userRoot, "clip.mp4")}`, userRoot, ytState);
  parseYtDlpLine("[download]  65.4% of 10.00MiB at 2.00MiB/s ETA 00:02", userRoot, ytState);
  assert.equal(ytState.outputPath, "clip.mp4");
  assert.equal(ytState.title, "clip");
  assert.equal(ytState.progressPercent, 65.4);

  const gdlState = {
    downloadedItems: 0,
    title: null as string | null,
    outputPath: null as string | null,
  };
  parseGalleryDlLine(
    path.join(userRoot, "pixiv", "001.png"),
    userRoot,
    userRoot,
    gdlState,
  );
  // Skipped/archived "# " line should not inflate downloadedItems
  parseGalleryDlLine(
    `# ${path.join(userRoot, "pixiv", "000.png")}`,
    userRoot,
    userRoot,
    gdlState,
  );
  assert.equal(gdlState.downloadedItems, 1);
  assert.equal(gdlState.outputPath, "pixiv/000.png");
  assert.equal(gdlState.title, "pixiv");
});

test("processDownloadJob captures permanent binary error from stderr and marks job FAILED immediately", async () => {
  const fakeYtDlp = createMockBinary(
    "yt-dlp-perm-error",
    `
      process.stderr.write("WARNING: some warning\\n");
      process.stderr.write("ERROR: [youtube] xyz123: Private video. Sign in if you've been granted access\\n");
      process.exit(1);
    `,
  );
  const prevBin = CONFIG.YTDLP_BIN;
  CONFIG.YTDLP_BIN = fakeYtDlp;

  try {
    const jobId = insertJob("https://www.youtube.com/watch?v=xyz123", DownloadEngine.YTDLP);
    await assert.rejects(
      () =>
        processDownloadJob({
          data: {
            jobId,
            userId: testUserId,
            url: "https://www.youtube.com/watch?v=xyz123",
            engine: DownloadEngine.YTDLP,
            targetSubPath: "",
          },
          attemptsMade: 0,
          opts: { attempts: 3 },
        }),
      (err: unknown) => err instanceof UnrecoverableError,
    );

    const row = db
      .select()
      .from(downloadJobs)
      .where(eq(downloadJobs.id, jobId))
      .get();
    assert.ok(row);
    assert.equal(row.status, DownloadStatus.FAILED);
    assert.equal(
      row.errorMessage,
      "[youtube] xyz123: Private video. Sign in if you've been granted access",
    );
  } finally {
    CONFIG.YTDLP_BIN = prevBin;
  }
});

test("processDownloadJob keeps transient binary error retryable until final attempt", async () => {
  const fakeYtDlp = createMockBinary(
    "yt-dlp-transient-error",
    `
      process.stderr.write("ERROR: Unable to download webpage: Connection reset by peer\\n");
      process.exit(1);
    `,
  );
  const prevBin = CONFIG.YTDLP_BIN;
  CONFIG.YTDLP_BIN = fakeYtDlp;

  try {
    const jobId = insertJob("https://example.com/video", DownloadEngine.YTDLP);

    // Attempt 1 of 3 -> throws normal Error, DB stays RUNNING
    await assert.rejects(
      () =>
        processDownloadJob({
          data: {
            jobId,
            userId: testUserId,
            url: "https://example.com/video",
            engine: DownloadEngine.YTDLP,
            targetSubPath: "",
          },
          attemptsMade: 0,
          opts: { attempts: 3 },
        }),
      (err: unknown) => err instanceof Error && !(err instanceof UnrecoverableError),
    );

    const afterAttempt1 = db
      .select()
      .from(downloadJobs)
      .where(eq(downloadJobs.id, jobId))
      .get();
    assert.equal(afterAttempt1?.status, DownloadStatus.QUEUED);

    // Attempt 3 of 3 (final attempt) -> marks FAILED with binary stderr error
    await assert.rejects(() =>
      processDownloadJob({
        data: {
          jobId,
          userId: testUserId,
          url: "https://example.com/video",
          engine: DownloadEngine.YTDLP,
          targetSubPath: "",
        },
        attemptsMade: 2,
        opts: { attempts: 3 },
      }),
    );

    const afterFinal = db
      .select()
      .from(downloadJobs)
      .where(eq(downloadJobs.id, jobId))
      .get();
    assert.equal(afterFinal?.status, DownloadStatus.FAILED);
    assert.equal(
      afterFinal?.errorMessage,
      "Unable to download webpage: Connection reset by peer",
    );
  } finally {
    CONFIG.YTDLP_BIN = prevBin;
  }
});

test("processDownloadJob falls back in AUTO mode and completes on gallery-dl", async () => {
  const fakeYtDlp = createMockBinary(
    "yt-dlp-unsupported",
    `
      process.stderr.write("ERROR: Unsupported URL: https://example.com/gallery/1\\n");
      process.exit(1);
    `,
  );
  const fakeGalleryDl = createMockBinary(
    "gallery-dl-ok",
    `
      const fs = require("node:fs");
      const path = require("node:path");
      const outFile = path.join(process.cwd(), "album", "page1.jpg");
      fs.mkdirSync(path.dirname(outFile), { recursive: true });
      fs.writeFileSync(outFile, "img");
      process.stdout.write(outFile + "\\n");
      process.exit(0);
    `,
  );

  const prevYt = CONFIG.YTDLP_BIN;
  const prevGdl = CONFIG.GALLERYDL_BIN;
  CONFIG.YTDLP_BIN = fakeYtDlp;
  CONFIG.GALLERYDL_BIN = fakeGalleryDl;

  try {
    const jobId = insertJob("https://example.com/gallery/1", DownloadEngine.AUTO);
    await processDownloadJob({
      data: {
        jobId,
        userId: testUserId,
        url: "https://example.com/gallery/1",
        engine: DownloadEngine.AUTO,
        targetSubPath: "",
      },
      attemptsMade: 0,
      opts: { attempts: 1 },
    });

    const row = db
      .select()
      .from(downloadJobs)
      .where(eq(downloadJobs.id, jobId))
      .get();
    assert.ok(row);
    assert.equal(row.status, DownloadStatus.COMPLETED);
    assert.equal(row.engine, DownloadEngine.GALLERYDL);
    assert.equal(row.progressPercent, 100);
    assert.equal(row.downloadedItems, 1);
    assert.equal(row.outputPath, "album/page1.jpg");
    assert.equal(row.errorMessage, null);
  } finally {
    CONFIG.YTDLP_BIN = prevYt;
    CONFIG.GALLERYDL_BIN = prevGdl;
  }
});

test("cancelActiveDownload sends SIGTERM and prevents FAILED status overwrite", async () => {
  const fakeSlow = createMockBinary(
    "yt-dlp-slow",
    `
      process.on("SIGTERM", () => {
        process.stderr.write("ERROR: Interrupted by user\\n");
        process.exit(1);
      });
      setInterval(() => {}, 1000);
    `,
  );
  const prevBin = CONFIG.YTDLP_BIN;
  CONFIG.YTDLP_BIN = fakeSlow;

  try {
    const jobId = insertJob("https://example.com/slow", DownloadEngine.YTDLP);
    const runPromise = processDownloadJob({
      data: {
        jobId,
        userId: testUserId,
        url: "https://example.com/slow",
        engine: DownloadEngine.YTDLP,
        targetSubPath: "",
      },
      attemptsMade: 0,
      opts: { attempts: 1 },
    });

    // Wait briefly for child process to spawn, then mark cancelled & kill
    await new Promise((r) => setTimeout(r, 150));
    db.update(downloadJobs)
      .set({ status: DownloadStatus.CANCELLED, updatedAt: new Date() })
      .where(eq(downloadJobs.id, jobId))
      .run();
    const signalled = cancelActiveDownload(jobId);
    assert.equal(signalled, true);

    await runPromise;

    const row = db
      .select()
      .from(downloadJobs)
      .where(eq(downloadJobs.id, jobId))
      .get();
    assert.equal(row?.status, DownloadStatus.CANCELLED);
    assert.equal(row?.errorMessage, null);
  } finally {
    CONFIG.YTDLP_BIN = prevBin;
  }
});

test("DownloadService.retry resets FAILED/CANCELLED jobs to QUEUED and rejects COMPLETED jobs", async (t) => {
  t.mock.method(downloadQueue, "add", async () => ({}) as never);

  const failedId = insertJob("https://example.com/failed", DownloadEngine.YTDLP);
  db.update(downloadJobs)
    .set({
      status: DownloadStatus.FAILED,
      errorMessage: "HTTP Error 503",
      downloadedItems: 4,
      totalItems: 10,
      updatedAt: new Date(),
    })
    .where(eq(downloadJobs.id, failedId))
    .run();

  const retried = await DownloadService.retry(testUserId, failedId);
  assert.equal(retried.status, DownloadStatus.QUEUED);
  assert.equal(retried.errorMessage, null);
  assert.equal(retried.downloadedItems, 4);
  assert.equal(retried.totalItems, 10);

  const completedId = insertJob("https://example.com/done", DownloadEngine.YTDLP);
  db.update(downloadJobs)
    .set({
      status: DownloadStatus.COMPLETED,
      progressPercent: 100,
      completedAt: new Date(),
      updatedAt: new Date(),
    })
    .where(eq(downloadJobs.id, completedId))
    .run();

  await assert.rejects(
    () => DownloadService.retry(testUserId, completedId),
    /Only failed or cancelled download jobs can be retried/,
  );
});

test("ProxyService CRUD, bulk import, per-user isolation, health check, cooldown, and CLI --proxy args", async () => {
  db.delete(proxies).run();
  resetProxyRotationCursor();

  // Create a second user to verify strict per-user isolation
  const otherUserId = crypto.randomUUID();
  db.insert(users)
    .values({
      id: otherUserId,
      username: `proxy-other-${otherUserId.slice(0, 8)}`,
      passwordHash: "hash",
      role: UserRole.USER,
      status: UserStatus.ACTIVE,
      createdAt: new Date(),
      updatedAt: new Date(),
    })
    .run();

  const p1 = ProxyService.create(testUserId, {
    name: "SG #1",
    url: "http://proxy1.local:8080",
    enabled: true,
  });
  assert.equal(p1.name, "SG #1");
  assert.equal(p1.status, ProxyHealthStatus.UNKNOWN);

  // Another user can add the exact same proxy URL independently and cannot access User A's proxy
  const otherProxy = ProxyService.create(otherUserId, {
    name: "Other User Proxy",
    url: "http://proxy1.local:8080",
    enabled: true,
  });
  assert.notEqual(otherProxy.id, p1.id);
  assert.equal(ProxyService.list(otherUserId).proxies.length, 1);
  assert.throws(() => ProxyService.update(otherUserId, p1.id, { enabled: false }), /Proxy not found/);
  assert.throws(() => ProxyService.delete(otherUserId, p1.id), /Proxy not found/);
  assert.equal(ProxyService.selectProxyForDownload(otherUserId), null); // other user's config is disabled

  const bulk = ProxyService.bulkCreate(testUserId, {
    urls: [
      "http://proxy1.local:8080", // duplicate for testUserId -> skipped
      "socks5h://user:secret@proxy2.local:1080",
    ],
    enabled: true,
  });
  assert.equal(bulk.createdCount, 1);
  assert.equal(bulk.skippedCount, 1);
  const p2 = bulk.proxies[0]!;
  assert.equal(p2.hasCredentials, true);
  assert.ok(!p2.url.includes("secret"));

  // Master switch disabled -> returns null
  ProxyService.updateConfig(testUserId, { enabled: false });
  assert.equal(ProxyService.selectProxyForDownload(testUserId), null);

  // Enable master switch for testUserId -> round-robin rotation alternates between p1 and p2
  ProxyService.updateConfig(testUserId, {
    enabled: true,
    rotationStrategy: ProxyRotationStrategy.ROUND_ROBIN,
    cooldownMinutes: 5,
  });
  // Other user still has routing disabled
  assert.equal(ProxyService.selectProxyForDownload(otherUserId), null);

  const firstId = ProxyService.selectProxyForDownload(testUserId)?.id;
  const secondId = ProxyService.selectProxyForDownload(testUserId)?.id;
  const thirdId = ProxyService.selectProxyForDownload(testUserId)?.id;
  assert.ok(firstId && secondId && firstId !== secondId);
  assert.deepEqual(new Set([firstId, secondId]), new Set([p1.id, p2.id]));
  assert.equal(thirdId, firstId);

  // Mark p1 failed -> goes into cooldown, next selections skip p1 and use p2
  ProxyService.recordDownloadFailure(testUserId, p1.id, "Unable to connect to proxy");
  assert.equal(ProxyService.selectProxyForDownload(testUserId)?.id, p2.id);
  assert.equal(ProxyService.selectProxyForDownload(testUserId)?.id, p2.id);

  assert.equal(
    parseProbeExitIp("fl=123f\nh=cloudflare.com\nip=203.0.113.42\nloc=SG\n"),
    "203.0.113.42 (SG)",
  );
  assert.equal(parseProbeExitIp("198.51.100.7\n"), "198.51.100.7");

  // Health test probe recovers p1 and stores Exit IP + latency
  setProxyProbeForTests(async () => ({
    ok: true,
    exitIp: "203.0.113.42",
    latencyMs: 85,
    error: null,
  }));
  try {
    const testRes = await ProxyService.testProxy(testUserId, p1.id);
    assert.equal(testRes.ok, true);
    assert.equal(testRes.proxy.status, ProxyHealthStatus.HEALTHY);
    assert.equal(testRes.proxy.lastExitIp, "203.0.113.42");
    assert.equal(testRes.proxy.lastLatencyMs, 85);
    assert.equal(testRes.proxy.cooldownUntil, null);
  } finally {
    setProxyProbeForTests(null);
  }

  // CLI args include --proxy for both yt-dlp and gallery-dl when set
  const ytArgs = buildCliArgs({
    engine: DownloadEngine.YTDLP,
    url: "https://example.com/v",
    userRootAbs: downloadsDir,
    outputDirAbs: downloadsDir,
    proxyUrl: "socks5h://user:secret@proxy2.local:1080",
  });
  const ytProxyIdx = ytArgs.indexOf("--proxy");
  assert.ok(ytProxyIdx >= 0);
  assert.equal(ytArgs[ytProxyIdx + 1], "socks5h://user:secret@proxy2.local:1080");

  const gdlArgs = buildCliArgs({
    engine: DownloadEngine.GALLERYDL,
    url: "https://example.com/g",
    userRootAbs: downloadsDir,
    outputDirAbs: downloadsDir,
    proxyUrl: "http://proxy1.local:8080",
  });
  const gdlProxyIdx = gdlArgs.indexOf("--proxy");
  assert.ok(gdlProxyIdx >= 0);
  assert.equal(gdlArgs[gdlProxyIdx + 1], "http://proxy1.local:8080");

  ProxyService.updateConfig(testUserId, { enabled: false });
  db.delete(proxies).run();
  db.delete(users).where(eq(users.id, otherUserId)).run();
});

test("processDownloadJob rotates --proxy, cools down dead proxy on failure, and omits --proxy when disabled", async () => {
  db.delete(proxies).run();
  resetProxyRotationCursor();

  const logFile = path.join(tempRoot, "proxy-args.log");
  const fakeBin = createMockBinary(
    "yt-dlp-proxy-probe",
    `
      const fs = require("node:fs");
      const idx = process.argv.indexOf("--proxy");
      const val = idx >= 0 ? process.argv[idx + 1] : "NONE";
      fs.appendFileSync(${JSON.stringify(logFile)}, val + "\\n");
      if (val === "http://dead.local:8080") {
        process.stderr.write("ERROR: Unable to connect to proxy: Connection refused\\n");
        process.exit(1);
      }
      process.exit(0);
    `,
  );

  const prevBin = CONFIG.YTDLP_BIN;
  CONFIG.YTDLP_BIN = fakeBin;

  try {
    const deadProxy = ProxyService.create(testUserId, {
      name: "Dead",
      url: "http://dead.local:8080",
      enabled: true,
    });
    // Ensure deterministic ordering: deadProxy is always first in round-robin
    db.update(proxies)
      .set({ createdAt: new Date(Date.now() - 10_000) })
      .where(eq(proxies.id, deadProxy.id))
      .run();
    ProxyService.create(testUserId, {
      name: "Alive",
      url: "socks5://alive.local:1080",
      enabled: true,
    });
    ProxyService.updateConfig(testUserId, {
      enabled: true,
      rotationStrategy: ProxyRotationStrategy.ROUND_ROBIN,
      cooldownMinutes: 5,
    });

    // Job 1 hits dead proxy -> throws retryable Error and puts dead proxy on cooldown
    const job1 = insertJob("https://example.com/p/1", DownloadEngine.YTDLP);
    await assert.rejects(() =>
      processDownloadJob({
        data: {
          jobId: job1,
          userId: testUserId,
          url: "https://example.com/p/1",
          engine: DownloadEngine.YTDLP,
          targetSubPath: "",
        },
        attemptsMade: 0,
        opts: { attempts: 3 },
      }),
    );

    const deadAfterFail = ProxyService.list(testUserId).proxies.find((p) => p.id === deadProxy.id);
    assert.equal(deadAfterFail?.status, ProxyHealthStatus.UNHEALTHY);
    assert.ok(deadAfterFail?.cooldownUntil);

    // Retry of job 1 + job 2 both skip dead proxy and succeed via alive proxy
    await processDownloadJob({
      data: {
        jobId: job1,
        userId: testUserId,
        url: "https://example.com/p/1",
        engine: DownloadEngine.YTDLP,
        targetSubPath: "",
      },
      attemptsMade: 1,
      opts: { attempts: 3 },
    });

    const job2 = insertJob("https://example.com/p/2", DownloadEngine.YTDLP);
    await processDownloadJob({
      data: {
        jobId: job2,
        userId: testUserId,
        url: "https://example.com/p/2",
        engine: DownloadEngine.YTDLP,
        targetSubPath: "",
      },
      attemptsMade: 0,
      opts: { attempts: 1 },
    });

    // Disable routing -> next job omits --proxy
    ProxyService.updateConfig(testUserId, { enabled: false });
    const job3 = insertJob("https://example.com/p/off", DownloadEngine.YTDLP);
    await processDownloadJob({
      data: {
        jobId: job3,
        userId: testUserId,
        url: "https://example.com/p/off",
        engine: DownloadEngine.YTDLP,
        targetSubPath: "",
      },
      attemptsMade: 0,
      opts: { attempts: 1 },
    });

    const lines = fs.readFileSync(logFile, "utf8").trim().split("\n");
    assert.deepEqual(lines, [
      "http://dead.local:8080",
      "socks5://alive.local:1080",
      "socks5://alive.local:1080",
      "NONE",
    ]);
  } finally {
    CONFIG.YTDLP_BIN = prevBin;
    ProxyService.updateConfig(testUserId, { enabled: false });
    db.delete(proxies).run();
  }
});

test("downloadLogStore sanitizes credentials/ANSI, streams live entries, and clears cleanly", () => {
  assert.equal(
    sanitizeCliLogLine(
      "\u001b[32mUsing proxy http://myuser:supersecret@p.webshare.io:80/\u001b[0m",
    ),
    "Using proxy http://myuser:***@p.webshare.io:80/",
  );
  assert.equal(
    sanitizeCliLogLine("socks5h://alice:pw123@proxy.local:1080"),
    "socks5h://alice:***@proxy.local:1080",
  );

  const jobId = `log-test-${crypto.randomUUID()}`;
  const received: string[] = [];
  const unsubscribe = downloadLogStore.subscribe(jobId, (entry) => {
    received.push(`${entry.stream}:${entry.text}`);
  });

  downloadLogStore.append(jobId, "stdout", "[download] 50.0% of 10MiB");
  downloadLogStore.append(jobId, "stderr", "WARNING: retrying via http://u:p@host:80");
  unsubscribe();
  downloadLogStore.append(jobId, "system", "Completed");

  assert.deepEqual(received, [
    "stdout:[download] 50.0% of 10MiB",
    "stderr:WARNING: retrying via http://u:***@host:80",
  ]);
  assert.equal(downloadLogStore.getSnapshot(jobId).length, 3);

  downloadLogStore.clear(jobId);
  assert.equal(downloadLogStore.getSnapshot(jobId).length, 0);
});

test("runNativeDownloaderCli enforces inactivity timeout on stalled child process", async () => {
  const hangingBin = createMockBinary(
    "gallery-dl-hang",
    `
      setInterval(() => {}, 1000);
    `,
  );

  const userRoot = path.join(downloadsDir, testUserId);
  fs.mkdirSync(userRoot, { recursive: true });

  const result = await runNativeDownloaderCli({
    engine: DownloadEngine.GALLERYDL,
    bin: hangingBin,
    url: "https://example.com/hang",
    userRootAbs: userRoot,
    outputDirAbs: userRoot,
    inactivityTimeoutMs: 200,
  });

  assert.equal(result.ok, false);
  assert.equal(result.isPermanentError, false);
  assert.match(result.errorMessage ?? "", /timed out/i);
});

test("DownloadService.delete kills active child process so worker slot is released", async () => {
  const slowBin = createMockBinary(
    "yt-dlp-delete-kill",
    `
      process.on("SIGTERM", () => process.exit(1));
      setInterval(() => {}, 1000);
    `,
  );
  const prevBin = CONFIG.YTDLP_BIN;
  CONFIG.YTDLP_BIN = slowBin;

  try {
    const jobId = insertJob("https://example.com/delete-while-running", DownloadEngine.YTDLP);
    const runPromise = processDownloadJob({
      data: {
        jobId,
        userId: testUserId,
        url: "https://example.com/delete-while-running",
        engine: DownloadEngine.YTDLP,
        targetSubPath: "",
      },
      attemptsMade: 0,
      opts: { attempts: 1 },
    });

    await new Promise((r) => setTimeout(r, 150));
    const delRes = await DownloadService.delete(testUserId, jobId);
    assert.equal(delRes.deleted, true);

    // Worker promise must resolve promptly once delete kills the child process
    await runPromise;

    const row = db
      .select()
      .from(downloadJobs)
      .where(eq(downloadJobs.id, jobId))
      .get();
    assert.equal(row, undefined);
  } finally {
    CONFIG.YTDLP_BIN = prevBin;
  }
});

test("isPermanentBinaryError treats AuthorizationError as retryable when routed through a proxy", () => {
  const msg = "[exhentai][error] AuthorizationError: Insufficient privileges to access this resource";
  assert.equal(isPermanentBinaryError(msg, false), true);
  assert.equal(isPermanentBinaryError(msg, true), false);
});

test("fast cancel -> retry race does not allow dying child to overwrite retried job to FAILED", async (t) => {
  t.mock.method(downloadQueue, "add", async () => ({}) as never);

  const slowExitBin = createMockBinary(
    "yt-dlp-slow-sigterm",
    `
      process.on("SIGTERM", () => {
        setTimeout(() => {
          process.stderr.write("ERROR: Interrupted by SIGTERM\\n");
          process.exit(1);
        }, 120);
      });
      setInterval(() => {}, 1000);
    `,
  );
  const prevBin = CONFIG.YTDLP_BIN;
  CONFIG.YTDLP_BIN = slowExitBin;

  try {
    const jobId = insertJob("https://example.com/cancel-retry-race", DownloadEngine.YTDLP);
    const oldRun = processDownloadJob({
      data: {
        jobId,
        userId: testUserId,
        url: "https://example.com/cancel-retry-race",
        engine: DownloadEngine.YTDLP,
        targetSubPath: "",
      },
      attemptsMade: 0,
      opts: { attempts: 1 },
    });

    // Wait for child to spawn, then cancel AND immediately retry while old child is still exiting
    await new Promise((r) => setTimeout(r, 120));
    await DownloadService.cancel(testUserId, jobId);
    const retried = await DownloadService.retry(testUserId, jobId);
    assert.equal(retried.status, DownloadStatus.QUEUED);

    // Wait for old execution to finish exiting
    await oldRun;

    const afterOldExit = db
      .select()
      .from(downloadJobs)
      .where(eq(downloadJobs.id, jobId))
      .get();
    assert.equal(afterOldExit?.status, DownloadStatus.QUEUED);
    assert.equal(afterOldExit?.errorMessage, null);
  } finally {
    CONFIG.YTDLP_BIN = prevBin;
  }
});

test("SiteProfileService encrypts secrets, isolates per user, matches domains, and generates/cleans CLI config files", () => {
  // Crypto round-trip
  const cipher = encryptSiteAuthPayload({ refreshToken: "pixiv-secret-rt-123" });
  assert.ok(!cipher.includes("pixiv-secret-rt-123"));
  assert.deepEqual(decryptSiteAuthPayload(cipher), {
    refreshToken: "pixiv-secret-rt-123",
  });

  // Pixiv code extraction from callback URL or raw code
  assert.equal(
    extractPixivCode("pixiv://account/login?code=abc_123&via=login"),
    "abc_123",
  );
  assert.equal(extractPixivCode("raw_code_xyz"), "raw_code_xyz");

  // Create Pixiv OAuth site profile for testUserId
  const pixivProfile = SiteProfileService.create(testUserId, {
    name: "My Pixiv",
    domains: ["pixiv.net"],
    defaultEngine: DownloadEngine.GALLERYDL,
    authMethod: SiteAuthMethod.OAUTH,
    options: {
      browserProfile: BrowserProfile.FIREFOX,
      requestDelaySeconds: 2,
    },
    enabled: true,
    authPayload: { refreshToken: "rt_pixiv_super_secret" },
  });
  assert.equal(pixivProfile.extractor, "pixiv");
  assert.equal(pixivProfile.defaultEngine, DownloadEngine.GALLERYDL);
  assert.equal(pixivProfile.options.browserProfile, BrowserProfile.FIREFOX);
  assert.equal(pixivProfile.options.requestDelaySeconds, 2);
  assert.deepEqual(pixivProfile.configuredAuthFields, ["refreshToken"]);

  // Other user must NOT match testUserId's site profiles
  const otherUserExec = SiteProfileService.prepareCliExecution(
    "other-user-id",
    "https://www.pixiv.net/artworks/12345",
    DownloadEngine.GALLERYDL,
  );
  assert.equal(otherUserExec.extraArgs.length, 0);

  // Matching user gets ephemeral --config JSON + --option browser=firefox and cleanup removes temp files
  const gdlExec = SiteProfileService.prepareCliExecution(
    testUserId,
    "https://www.pixiv.net/artworks/12345",
    DownloadEngine.GALLERYDL,
  );
  assert.ok(gdlExec.matchedSummary.length >= 1);
  assert.ok(gdlExec.extraArgs.includes("browser=firefox"));
  const cfgIdx = gdlExec.extraArgs.indexOf("--config");
  assert.ok(cfgIdx >= 0);
  const cfgPath = gdlExec.extraArgs[cfgIdx + 1]!;
  const cfgJson = JSON.parse(fs.readFileSync(cfgPath, "utf8")) as {
    extractor: {
      "sleep-request"?: number;
      pixiv: { "refresh-token": string };
    };
  };
  assert.equal(cfgJson.extractor.pixiv["refresh-token"], "rt_pixiv_super_secret");
  assert.equal(cfgJson.extractor["sleep-request"], 2);

  gdlExec.cleanup();
  assert.equal(fs.existsSync(cfgPath), false);

  // Disable profile -> no longer matched
  SiteProfileService.update(testUserId, pixivProfile.id, { enabled: false });
  const disabledExec = SiteProfileService.prepareCliExecution(
    testUserId,
    "https://www.pixiv.net/artworks/12345",
    DownloadEngine.GALLERYDL,
  );
  assert.equal(disabledExec.extraArgs.length, 0);

  SiteProfileService.delete(testUserId, pixivProfile.id);
});

test("DownloadArchiveService syncs per-file archive keys across download, rename, move, partial/folder/full delete, and external disk removal", async () => {
  const archiveUserId = crypto.randomUUID();
  db.insert(users)
    .values({
      id: archiveUserId,
      username: `archive-user-${archiveUserId.slice(0, 8)}`,
      passwordHash: "hash",
      role: UserRole.USER,
      status: UserStatus.ACTIVE,
      createdAt: new Date(),
      updatedAt: new Date(),
    })
    .run();

  const userRoot = FilesService.ensureUserRootDir(archiveUserId);
  const ytArchivePath = path.join(userRoot, YTDLP_ARCHIVE_FILENAME);
  const gdlArchivePath = path.join(userRoot, GALLERYDL_ARCHIVE_FILENAME);

  const readYtKeys = (): string[] =>
    fs.existsSync(ytArchivePath)
      ? fs
          .readFileSync(ytArchivePath, "utf8")
          .split(/\r?\n/)
          .map((l) => l.trim())
          .filter(Boolean)
      : [];

  const readGdlKeys = (): string[] => {
    if (!fs.existsSync(gdlArchivePath)) return [];
    const adb = new Database(gdlArchivePath);
    try {
      return (adb.prepare("SELECT entry FROM archive ORDER BY entry").all() as Array<{ entry: string }>).map(
        (r) => r.entry,
      );
    } finally {
      adb.close();
    }
  };

  // Verify buildCliArgs includes archive sync flags
  const ytCliArgs = buildCliArgs({
    engine: DownloadEngine.YTDLP,
    url: "https://youtube.com/watch?v=abc",
    userRootAbs: userRoot,
    outputDirAbs: userRoot,
  });
  assert.ok(ytCliArgs.includes("--no-simulate"));
  assert.ok(ytCliArgs.includes("--no-quiet"));
  assert.ok(ytCliArgs.includes("--progress"));
  assert.ok(ytCliArgs.some((a) => a.startsWith(`after_move:${ARCHIVE_MARKER_PREFIX}`)));

  const gdlCliArgs = buildCliArgs({
    engine: DownloadEngine.GALLERYDL,
    url: "https://pixiv.net/artworks/1",
    userRootAbs: userRoot,
    outputDirAbs: userRoot,
  });
  assert.ok(gdlCliArgs.includes('archive-pragma=["journal_mode=WAL"]'));
  assert.ok(gdlCliArgs.some((a) => a.startsWith(`after:${ARCHIVE_MARKER_PREFIX}`)));

  // Create mock binaries that write real files + real archive entries + emit markers
  const fakeYt = createMockBinary(
    "yt-dlp-archive-sync",
    `
      const fs = require("node:fs");
      const path = require("node:path");
      const archIdx = process.argv.indexOf("--download-archive");
      const archPath = process.argv[archIdx + 1];
      const outDir = process.cwd();
      const f1 = path.join(outDir, "clip1.mp4");
      const f2 = path.join(outDir, "clip2.mp4");
      fs.writeFileSync(f1, "v1");
      fs.writeFileSync(f2, "v2");
      fs.appendFileSync(archPath, "youtube vid1\\nyoutube vid2\\n");
      process.stdout.write("[download] 100% of 1.00MiB\\n");
      process.stdout.write(${JSON.stringify(ARCHIVE_MARKER_PREFIX)} + "Youtube\\tvid1\\t" + f1 + "\\n");
      process.stdout.write(${JSON.stringify(ARCHIVE_MARKER_PREFIX)} + "Youtube\\tvid2\\t" + f2 + "\\n");
      process.exit(0);
    `,
  );

  const fakeGdl = createMockBinary(
    "gallery-dl-archive-sync",
    `
      const fs = require("node:fs");
      const path = require("node:path");
      const outDir = process.cwd();
      const g1 = path.join(outDir, "AlbumA", "01.jpg");
      const g2 = path.join(outDir, "AlbumA", "02.jpg");
      const g3 = path.join(outDir, "AlbumB", "01.jpg");
      fs.mkdirSync(path.dirname(g1), { recursive: true });
      fs.mkdirSync(path.dirname(g3), { recursive: true });
      fs.writeFileSync(g1, "i1");
      fs.writeFileSync(g2, "i2");
      fs.writeFileSync(g3, "i3");
      process.stdout.write(g1 + "\\n");
      process.stdout.write(${JSON.stringify(ARCHIVE_MARKER_PREFIX)} + "pixiv_1_1\\n");
      process.stdout.write(g2 + "\\n");
      process.stdout.write(${JSON.stringify(ARCHIVE_MARKER_PREFIX)} + "pixiv_1_2\\n");
      process.stdout.write(g3 + "\\n");
      process.stdout.write(${JSON.stringify(ARCHIVE_MARKER_PREFIX)} + "pixiv_2_1\\n");
      process.exit(0);
    `,
  );

  const prevYt = CONFIG.YTDLP_BIN;
  const prevGdl = CONFIG.GALLERYDL_BIN;
  CONFIG.YTDLP_BIN = fakeYt;
  CONFIG.GALLERYDL_BIN = fakeGdl;

  try {
    // Run yt-dlp job first (creates clip1.mp4 & clip2.mp4 + yt-dlp archive)
    const ytJobId = crypto.randomUUID();
    db.insert(downloadJobs)
      .values({
        id: ytJobId,
        userId: archiveUserId,
        url: "https://youtube.com/playlist?list=1",
        engine: DownloadEngine.YTDLP,
        status: DownloadStatus.QUEUED,
        targetSubPath: "",
        createdAt: new Date(),
        updatedAt: new Date(),
      })
      .run();

    await processDownloadJob({
      data: {
        jobId: ytJobId,
        userId: archiveUserId,
        url: "https://youtube.com/playlist?list=1",
        engine: DownloadEngine.YTDLP,
        targetSubPath: "",
      },
      attemptsMade: 0,
      opts: { attempts: 1 },
    });

    // Verify internal archive markers are NOT leaked into user-facing download logs
    const ytLogs = downloadLogStore.getSnapshot(ytJobId);
    assert.ok(ytLogs.every((entry) => !entry.text.includes("__PRIVATEDL_ARCHIVE__")));

    // Seed gallery-dl SQLite archive (simulating gallery-dl writing its entries + one legacy untracked key)
    const gdlDb = new Database(gdlArchivePath);
    gdlDb.exec("CREATE TABLE IF NOT EXISTS archive (entry TEXT PRIMARY KEY)");
    gdlDb.exec(
      "INSERT INTO archive (entry) VALUES ('pixiv_1_1'), ('pixiv_1_2'), ('pixiv_2_1'), ('legacy_old_key')",
    );
    gdlDb.close();

    // Run gallery-dl job
    const gdlJobId = crypto.randomUUID();
    db.insert(downloadJobs)
      .values({
        id: gdlJobId,
        userId: archiveUserId,
        url: "https://pixiv.net/users/1",
        engine: DownloadEngine.GALLERYDL,
        status: DownloadStatus.QUEUED,
        targetSubPath: "",
        createdAt: new Date(),
        updatedAt: new Date(),
      })
      .run();

    await processDownloadJob({
      data: {
        jobId: gdlJobId,
        userId: archiveUserId,
        url: "https://pixiv.net/users/1",
        engine: DownloadEngine.GALLERYDL,
        targetSubPath: "",
      },
      attemptsMade: 0,
      opts: { attempts: 1 },
    });

    const gdlLogs = downloadLogStore.getSnapshot(gdlJobId);
    assert.ok(gdlLogs.every((entry) => !entry.text.includes("__PRIVATEDL_ARCHIVE__")));

    // 1. Delete 1 single image inside AlbumA -> ONLY pixiv_1_1 pruned, pixiv_1_2 & pixiv_2_1 kept
    await FilesService.deleteEntries(archiveUserId, ["AlbumA/01.jpg"]);
    assert.deepEqual(readGdlKeys(), ["legacy_old_key", "pixiv_1_2", "pixiv_2_1"]);

    // 2. Rename clip1.mp4 -> renamed1.mp4, move into MovedDir, then delete MovedDir -> youtube vid1 pruned, vid2 kept
    await FilesService.renameEntry(archiveUserId, "clip1.mp4", "renamed1.mp4");
    await FilesService.createDirectory(archiveUserId, "", "MovedDir");
    await FilesService.transferEntries(
      archiveUserId,
      "move",
      ["renamed1.mp4"],
      "MovedDir",
      MoveConflictStrategy.RENAME,
    );
    assert.deepEqual(readYtKeys(), ["youtube vid1", "youtube vid2"]);

    await FilesService.deleteEntries(archiveUserId, ["MovedDir"]);
    assert.deepEqual(readYtKeys(), ["youtube vid2"]);

    // 3. Delete entire AlbumA folder -> pixiv_1_2 pruned, pixiv_2_1 kept
    await FilesService.deleteEntries(archiveUserId, ["AlbumA"]);
    assert.deepEqual(readGdlKeys(), ["legacy_old_key", "pixiv_2_1"]);

    // 4. External disk deletion (outside File Manager) -> reconcileWithDisk prunes missing clip2.mp4 key
    fs.rmSync(path.join(userRoot, "clip2.mp4"), { force: true });
    DownloadArchiveService.reconcileWithDisk(archiveUserId);
    assert.deepEqual(readYtKeys(), []);

    // 5. Delete remaining folder in root -> root is now empty -> legacy_old_key & sqlite archive completely cleared
    await FilesService.deleteEntries(archiveUserId, ["AlbumB"]);
    assert.equal(fs.existsSync(gdlArchivePath), false);
    assert.equal(fs.existsSync(ytArchivePath), false);
    const remainingDbEntries = db
      .select()
      .from(downloadArchiveEntries)
      .where(eq(downloadArchiveEntries.userId, archiveUserId))
      .all();
    assert.equal(remainingDbEntries.length, 0);
  } finally {
    CONFIG.YTDLP_BIN = prevYt;
    CONFIG.GALLERYDL_BIN = prevGdl;
    db.delete(users).where(eq(users.id, archiveUserId)).run();
  }
});

test("re-downloading already-archived/skipped items reports 0 downloadedItems instead of 1", async () => {
  const userRoot = FilesService.ensureUserRootDir(testUserId);
  const existingImg = path.join(userRoot, "ExistingGallery", "01.jpg");
  fs.mkdirSync(path.dirname(existingImg), { recursive: true });
  fs.writeFileSync(existingImg, "img");

  const fakeGdlSkipped = createMockBinary(
    "gallery-dl-all-skipped",
    `
      process.stdout.write("# " + ${JSON.stringify(existingImg)} + "\\n");
      process.exit(0);
    `,
  );
  const fakeYtSkipped = createMockBinary(
    "yt-dlp-all-skipped",
    `
      process.stdout.write("[download] abc123: has already been recorded in the archive\\n");
      process.exit(0);
    `,
  );

  const gdlRes = await runNativeDownloaderCli({
    engine: DownloadEngine.GALLERYDL,
    bin: fakeGdlSkipped,
    url: "https://pixiv.net/artworks/999",
    userRootAbs: userRoot,
    outputDirAbs: userRoot,
  });
  assert.equal(gdlRes.ok, true);
  assert.equal(gdlRes.downloadedItems, 0);
  assert.equal(gdlRes.outputPath, "ExistingGallery/01.jpg");

  const ytRes = await runNativeDownloaderCli({
    engine: DownloadEngine.YTDLP,
    bin: fakeYtSkipped,
    url: "https://youtube.com/watch?v=abc123",
    userRootAbs: userRoot,
    outputDirAbs: userRoot,
  });
  assert.equal(ytRes.ok, true);
  assert.equal(ytRes.downloadedItems, 0);
});

test("SiteProfile options mapper & worker apply defaultEngine, defaultSubPath, proxyPolicy, videoQuality, delay, and browserProfile", async () => {
  db.delete(proxies).run();
  resetProxyRotationCursor();

  // Mapper unit assertions
  const ytMapped = mapSiteOptionsToYtDlp({
    ...DEFAULT_SITE_PROFILE_OPTIONS,
    videoQuality: VideoQualityPreset.P1080,
    requestDelaySeconds: 3,
    browserProfile: BrowserProfile.FIREFOX,
  });
  assert.ok(ytMapped.args.includes("-f"));
  assert.ok(ytMapped.args.includes("--sleep-requests"));
  assert.ok(!ytMapped.args.includes("browser=firefox")); // gallery-dl-only for now

  const gdlMapped = mapSiteOptionsToGalleryDl({
    ...DEFAULT_SITE_PROFILE_OPTIONS,
    videoQuality: VideoQualityPreset.AUDIO_ONLY,
    requestDelaySeconds: 4,
    browserProfile: BrowserProfile.CHROME,
  });
  assert.ok(gdlMapped.args.includes("browser=chrome"));
  assert.equal(gdlMapped.extractorConfig["sleep-request"], 4);
  assert.ok(!gdlMapped.args.includes("-x")); // yt-dlp-only

  // Set up 1 user proxy with global routing DISABLED
  const userProxy = ProxyService.create(testUserId, {
    name: "Site Force Proxy",
    url: "http://forced-proxy.local:8080",
    enabled: true,
  });
  ProxyService.updateConfig(testUserId, { enabled: false });

  // Site profile 1: Auth=NONE, defaultEngine=gallery-dl, proxyPolicy=PROXY, defaultSubPath="custom-gallery", browser=firefox
  const gdlProfile = SiteProfileService.create(testUserId, {
    name: "Gallery Rule",
    domains: ["example.org"],
    defaultEngine: DownloadEngine.GALLERYDL,
    authMethod: SiteAuthMethod.NONE,
    options: {
      proxyPolicy: SiteProxyPolicy.PROXY,
      defaultSubPath: "custom-gallery",
      browserProfile: BrowserProfile.FIREFOX,
    },
    enabled: true,
  });

  // Site profile 2: Auth=NONE, proxyPolicy=DIRECT, videoQuality=AUDIO_ONLY
  const ytProfile = SiteProfileService.create(testUserId, {
    name: "Direct Audio Rule",
    domains: ["audio-direct.example"],
    defaultEngine: DownloadEngine.YTDLP,
    authMethod: SiteAuthMethod.NONE,
    options: {
      proxyPolicy: SiteProxyPolicy.DIRECT,
      videoQuality: VideoQualityPreset.AUDIO_ONLY,
    },
    enabled: true,
  });

  const probeLog = path.join(tempRoot, "site-profile-worker.log");
  const fakeGdl = createMockBinary(
    "gallery-dl-site-profile",
    `
      const fs = require("node:fs");
      const path = require("node:path");
      const pIdx = process.argv.indexOf("--proxy");
      const proxy = pIdx >= 0 ? process.argv[pIdx + 1] : "NONE";
      const browser = process.argv.find((a) => a.startsWith("browser=")) || "NONE";
      const folder = path.basename(process.cwd());
      fs.appendFileSync(${JSON.stringify(probeLog)}, "gdl|" + proxy + "|" + browser + "|" + folder + "\\n");
      process.exit(0);
    `,
  );
  const fakeYt = createMockBinary(
    "yt-dlp-site-profile",
    `
      const fs = require("node:fs");
      const pIdx = process.argv.indexOf("--proxy");
      const proxy = pIdx >= 0 ? process.argv[pIdx + 1] : "NONE";
      const audioOnly = process.argv.includes("-x") ? "AUDIO" : "VIDEO";
      fs.appendFileSync(${JSON.stringify(probeLog)}, "yt|" + proxy + "|" + audioOnly + "\\n");
      process.exit(0);
    `,
  );

  const prevGdl = CONFIG.GALLERYDL_BIN;
  const prevYt = CONFIG.YTDLP_BIN;
  CONFIG.GALLERYDL_BIN = fakeGdl;
  CONFIG.YTDLP_BIN = fakeYt;

  try {
    // Job 1: engine=AUTO, targetSubPath="" -> inherits gallery-dl, forced proxy (even though global off!), browser=firefox, folder=custom-gallery
    const job1 = insertJob("https://example.org/post/1", DownloadEngine.AUTO);
    await processDownloadJob({
      data: {
        jobId: job1,
        userId: testUserId,
        url: "https://example.org/post/1",
        engine: DownloadEngine.AUTO,
        targetSubPath: "",
      },
      attemptsMade: 0,
      opts: { attempts: 1 },
    });

    // Enable global proxy routing, then run Job 2 with proxyPolicy=DIRECT -> must bypass proxy and pass -x
    ProxyService.updateConfig(testUserId, { enabled: true });
    const job2 = insertJob(
      "https://audio-direct.example/v/1",
      DownloadEngine.AUTO,
    );
    await processDownloadJob({
      data: {
        jobId: job2,
        userId: testUserId,
        url: "https://audio-direct.example/v/1",
        engine: DownloadEngine.AUTO,
        targetSubPath: "",
      },
      attemptsMade: 0,
      opts: { attempts: 1 },
    });

    const lines = fs.readFileSync(probeLog, "utf8").trim().split("\n");
    assert.deepEqual(lines, [
      "gdl|http://forced-proxy.local:8080|browser=firefox|custom-gallery",
      "yt|NONE|AUDIO",
    ]);
  } finally {
    CONFIG.GALLERYDL_BIN = prevGdl;
    CONFIG.YTDLP_BIN = prevYt;
    ProxyService.updateConfig(testUserId, { enabled: false });
    ProxyService.delete(testUserId, userProxy.id);
    SiteProfileService.delete(testUserId, gdlProfile.id);
    SiteProfileService.delete(testUserId, ytProfile.id);
  }
});

test("buildCliArgs configures gallery-dl native Ugoira MP4 conversion with single-zip archive tracking", () => {
  const userRootAbs = path.join(downloadsDir, testUserId);
  const args = buildCliArgs({
    engine: DownloadEngine.GALLERYDL,
    url: "https://www.pixiv.net/en/artworks/12345678",
    userRootAbs,
    outputDirAbs: userRootAbs,
    ffmpegBin: "/opt/bin/ffmpeg",
  });

  const ugoiraIdx = args.indexOf("--ugoira");
  assert.ok(ugoiraIdx !== -1, "should pass --ugoira");
  assert.equal(args[ugoiraIdx + 1], "mp4");

  assert.ok(
    args.includes("extractor.ugoira=true"),
    "should keep extractor.ugoira=true so gallery-dl downloads 1 zip and tracks 1 mp4 archive entry",
  );
  assert.ok(
    args.some(
      (a) =>
        a.startsWith("ffmpeg-args=") &&
        a.includes("libx264") &&
        a.includes("yuv420p") &&
        a.includes("+faststart"),
    ),
    "should pass H.264 yuv420p +faststart ffmpeg-args",
  );
  assert.ok(
    args.includes("ffmpeg-location=/opt/bin/ffmpeg"),
    "should pass custom ffmpeg-location to gallery-dl postprocessor",
  );

  const printIdx = args.indexOf("--Print");
  assert.ok(printIdx > ugoiraIdx, "--Print after hook should follow --ugoira");
  assert.equal(
    args[printIdx + 1],
    `after:${ARCHIVE_MARKER_PREFIX}{_archive_key}\t{_path}`,
  );
});

test("graceful shutdown interrupt flushes throttled progress, resets DB to QUEUED, and re-enqueues a :resume: job", async (t) => {
  const userRoot = FilesService.ensureUserRootDir(testUserId);
  const albumDir = path.join(userRoot, "ShutdownAlbum");
  fs.mkdirSync(albumDir, { recursive: true });
  const file1 = path.join(albumDir, "01.jpg");
  const file2 = path.join(albumDir, "02.jpg");
  fs.writeFileSync(file1, "img1");
  fs.writeFileSync(file2, "img2");

  const slowGdl = createMockBinary(
    "gallery-dl-shutdown-test",
    `
      process.stdout.write(${JSON.stringify(file1)} + "\\n");
      process.stdout.write(${JSON.stringify(file2)} + "\\n");
      process.on("SIGTERM", () => {
        setTimeout(() => process.exit(143), 20);
      });
      setInterval(() => {}, 1000);
    `,
  );

  const prevGdl = CONFIG.GALLERYDL_BIN;
  CONFIG.GALLERYDL_BIN = slowGdl;

  const addedJobs: Array<{ name: string; data: Record<string, unknown>; opts: Record<string, unknown> }> = [];
  t.mock.method(
    downloadQueue,
    "add",
    async (
      name: string,
      data: Record<string, unknown>,
      opts: Record<string, unknown> = {},
    ) => {
      addedJobs.push({ name, data, opts });
      return { id: opts.jobId } as never;
    },
  );

  const jobId = insertJob(
    "https://pixiv.net/artworks/777777",
    DownloadEngine.GALLERYDL,
  );
  const preSpawnJobId = insertJob(
    "https://pixiv.net/artworks/888888",
    DownloadEngine.GALLERYDL,
  );

  try {
    const runningPromise = processDownloadJob({
      data: {
        jobId,
        userId: testUserId,
        url: "https://pixiv.net/artworks/777777",
        engine: DownloadEngine.GALLERYDL,
        targetSubPath: "",
      },
      attemptsMade: 0,
      opts: { attempts: 3 },
    });

    // Wait briefly for child process to emit both files (well inside the 500ms progress throttle)
    await new Promise((r) => setTimeout(r, 120));
    const interrupted = interruptActiveDownloadsForShutdown();
    assert.equal(interrupted, 1);

    await runningPromise;

    const row = db
      .select()
      .from(downloadJobs)
      .where(eq(downloadJobs.id, jobId))
      .get()!;
    assert.equal(row.status, DownloadStatus.QUEUED);
    assert.equal(row.downloadedItems, 2);
    assert.equal(row.outputPath, "ShutdownAlbum/02.jpg");
    assert.equal(row.errorMessage, null);

    assert.equal(addedJobs.length, 1);
    assert.equal(addedJobs[0].data.jobId, jobId);
    assert.match(String(addedJobs[0].opts.jobId), new RegExp(`^${jobId}:resume:`));
    assert.equal(addedJobs[0].opts.attempts, 3);

    // A job dispatched right while workerShuttingDown is true must also re-enqueue instead of silently completing
    await processDownloadJob({
      data: {
        jobId: preSpawnJobId,
        userId: testUserId,
        url: "https://pixiv.net/artworks/888888",
        engine: DownloadEngine.GALLERYDL,
        targetSubPath: "",
      },
      attemptsMade: 0,
      opts: { attempts: 3 },
    });

    assert.equal(addedJobs.length, 2);
    assert.equal(addedJobs[1].data.jobId, preSpawnJobId);
    assert.match(
      String(addedJobs[1].opts.jobId),
      new RegExp(`^${preSpawnJobId}:resume:`),
    );
  } finally {
    resetWorkerShutdownState();
    CONFIG.GALLERYDL_BIN = prevGdl;
  }
});

test("removeBullMqJobsForDownload paginates beyond 500 queued jobs without truncating", async (t) => {
  const targetJobId = crypto.randomUUID();
  let removedTarget = false;

  t.mock.method(downloadQueue, "getJob", async () => undefined);
  t.mock.method(
    downloadQueue,
    "getJobs",
    async (types: string[], start = 0, end = 499) => {
      const state = types[0];
      if (state !== "waiting") return [];
      if (start === 0 && end === 499) {
        return Array.from({ length: 500 }, (_, i) => ({
          id: `other-${i}`,
          data: { jobId: `other-${i}` },
          remove: async () => {},
        })) as never;
      }
      if (start === 500) {
        return [
          {
            id: `${targetJobId}:retry:123`,
            data: { jobId: targetJobId },
            remove: async () => {
              removedTarget = true;
            },
          },
        ] as never;
      }
      return [];
    },
  );

  const removed = await removeBullMqJobsForDownload(targetJobId);
  assert.equal(removed, 1);
  assert.equal(removedTarget, true);
});

test("DownloadArchiveService.reconcileWithDiskAsync prunes externally deleted files asynchronously", async () => {
  const asyncUserId = crypto.randomUUID();
  const now = new Date();
  db.insert(users)
    .values({
      id: asyncUserId,
      username: `async_arch_${asyncUserId.slice(0, 6)}`,
      passwordHash: "hash",
      role: UserRole.USER,
      status: UserStatus.ACTIVE,
      createdAt: now,
      updatedAt: now,
    })
    .run();

  try {
    const userRoot = FilesService.ensureUserRootDir(asyncUserId);
    const keptFile = path.join(userRoot, "kept.mp4");
    const removedFile = path.join(userRoot, "removed.mp4");
    fs.writeFileSync(keptFile, "ok");
    fs.writeFileSync(removedFile, "bye");

    const ytArchivePath = path.join(userRoot, YTDLP_ARCHIVE_FILENAME);
    fs.writeFileSync(ytArchivePath, "youtube keep1\nyoutube gone1\n", "utf8");

    DownloadArchiveService.recordEntry(
      asyncUserId,
      DownloadEngine.YTDLP,
      "youtube keep1",
      "kept.mp4",
    );
    DownloadArchiveService.recordEntry(
      asyncUserId,
      DownloadEngine.YTDLP,
      "youtube gone1",
      "removed.mp4",
    );

    fs.rmSync(removedFile, { force: true });
    const res = await DownloadArchiveService.reconcileWithDiskAsync(asyncUserId);
    assert.equal(res.prunedYtDlp, 1);
    assert.equal(res.clearedAll, false);

    const remaining = fs
      .readFileSync(ytArchivePath, "utf8")
      .split(/\r?\n/)
      .filter(Boolean);
    assert.deepEqual(remaining, ["youtube keep1"]);
  } finally {
    db.delete(users).where(eq(users.id, asyncUserId)).run();
  }
});

test("preSpawnCancelledJobIds stays bounded and does not grow without limit", () => {
  const ids: string[] = [];
  for (let i = 0; i < 1050; i++) {
    const id = `synthetic-cancel-${i}`;
    ids.push(id);
    cancelActiveDownload(id);
  }
  assert.ok(
    getPreSpawnCancelledCount() <= 1000,
    "preSpawnCancelledJobIds should be capped at 1000 entries",
  );
  for (const id of ids) {
    clearCancelledDownloadFlag(id);
  }
});

test("gallery-dl --Print after:{_archive_key}\\t{_path} records post-processed Ugoira .mp4 path instead of deleted .zip", async () => {
  const ugoiraUserId = crypto.randomUUID();
  const now = new Date();
  db.insert(users)
    .values({
      id: ugoiraUserId,
      username: `ugoira_${ugoiraUserId.slice(0, 6)}`,
      passwordHash: "hash",
      role: UserRole.USER,
      status: UserStatus.ACTIVE,
      createdAt: now,
      updatedAt: now,
    })
    .run();

  try {
    const userRoot = FilesService.ensureUserRootDir(ugoiraUserId);
    const pixivDir = path.join(userRoot, "Pixiv");
    fs.mkdirSync(pixivDir, { recursive: true });
    const zipPath = path.join(pixivDir, "12345_p0.zip");
    const mp4Path = path.join(pixivDir, "12345_p0.mp4");
    const gdlArchivePath = path.join(userRoot, GALLERYDL_ARCHIVE_FILENAME);

    const mockGdlUgoira = createMockBinary(
      "gallery-dl-ugoira-postpath",
      `
        const fs = require("fs");
        fs.writeFileSync(${JSON.stringify(zipPath)}, "zip");
        process.stdout.write(${JSON.stringify(zipPath)} + "\\n");
        // Simulate ugoira postprocessor converting .zip -> .mp4 and deleting .zip
        fs.rmSync(${JSON.stringify(zipPath)}, { force: true });
        fs.writeFileSync(${JSON.stringify(mp4Path)}, "mp4");
        process.stdout.write(${JSON.stringify(ARCHIVE_MARKER_PREFIX)} + "pixiv_12345_p0\\t" + ${JSON.stringify(mp4Path)} + "\\n");
        process.exit(0);
      `,
    );

    const gdlDb = new Database(gdlArchivePath);
    gdlDb.exec("CREATE TABLE IF NOT EXISTS archive (entry TEXT PRIMARY KEY)");
    gdlDb.prepare("INSERT OR IGNORE INTO archive (entry) VALUES (?)").run("pixiv_12345_p0");
    gdlDb.close();

    const recorded: Array<{ archiveKey: string; relPath: string }> = [];
    const res = await runNativeDownloaderCli({
      engine: DownloadEngine.GALLERYDL,
      bin: mockGdlUgoira,
      url: "https://www.pixiv.net/en/artworks/12345",
      userRootAbs: userRoot,
      outputDirAbs: pixivDir,
      onArchiveEntry: (entry) => {
        recorded.push({ archiveKey: entry.archiveKey, relPath: entry.relPath });
        DownloadArchiveService.recordEntry(
          ugoiraUserId,
          entry.engine,
          entry.archiveKey,
          entry.relPath,
        );
      },
    });

    assert.equal(res.ok, true);
    assert.equal(res.outputPath, "Pixiv/12345_p0.mp4");
    assert.deepEqual(recorded, [
      { archiveKey: "pixiv_12345_p0", relPath: "Pixiv/12345_p0.mp4" },
    ]);

    // Subsequent reconcileWithDiskAsync must keep the Ugoira key because .mp4 exists on disk
    const reconciled = await DownloadArchiveService.reconcileWithDiskAsync(ugoiraUserId);
    assert.equal(reconciled.prunedGalleryDl, 0);
    const checkDb = new Database(gdlArchivePath, { readonly: true });
    const rows = checkDb.prepare("SELECT entry FROM archive").all() as Array<{ entry: string }>;
    checkDb.close();
    assert.deepEqual(rows.map((r) => r.entry), ["pixiv_12345_p0"]);
  } finally {
    db.delete(users).where(eq(users.id, ugoiraUserId)).run();
  }
});

test("cancelling a job during async reconcileWithDiskAsync never resurrects DB status to RUNNING", async (t) => {
  const spawnMarker = path.join(tempRoot, `spawn-marker-${crypto.randomUUID()}`);
  const spyBin = createMockBinary(
    "yt-dlp-should-not-spawn",
    `
      const fs = require("fs");
      fs.writeFileSync(${JSON.stringify(spawnMarker)}, "spawned");
      process.exit(0);
    `,
  );
  const prevYt = CONFIG.YTDLP_BIN;
  CONFIG.YTDLP_BIN = spyBin;

  const jobId = insertJob("https://example.com/cancel-during-reconcile", DownloadEngine.YTDLP);

  t.mock.method(downloadQueue, "getJob", async () => undefined);
  t.mock.method(downloadQueue, "getJobs", async () => [] as never);
  t.mock.method(DownloadArchiveService, "reconcileWithDiskAsync", async () => {
    // Simulate user cancelling the job while disk reconciliation is awaiting I/O
    await DownloadService.cancel(testUserId, jobId);
    return { prunedYtDlp: 0, prunedGalleryDl: 0, clearedAll: false };
  });

  try {
    await processDownloadJob({
      data: {
        jobId,
        userId: testUserId,
        url: "https://example.com/cancel-during-reconcile",
        engine: DownloadEngine.YTDLP,
        targetSubPath: "",
      },
      attemptsMade: 0,
      opts: { attempts: 3 },
    });

    const row = db
      .select()
      .from(downloadJobs)
      .where(eq(downloadJobs.id, jobId))
      .get()!;
    assert.equal(row.status, DownloadStatus.CANCELLED);
    assert.equal(fs.existsSync(spawnMarker), false);
  } finally {
    CONFIG.YTDLP_BIN = prevYt;
    clearCancelledDownloadFlag(jobId);
  }
});

test("reconcileDownloadJobsOnStartup and removeBullMqJobsForDownload recognize paused BullMQ queue jobs", async (t) => {
  const pausedJobId = insertJob("https://example.com/paused-job", DownloadEngine.YTDLP);
  let removedFromPaused = false;
  const requeuedJobIds: string[] = [];

  t.mock.method(downloadQueue, "waitUntilReady", async () => ({}) as never);
  t.mock.method(downloadQueue, "getJob", async () => undefined);
  t.mock.method(
    downloadQueue,
    "add",
    async (_name: string, data: { jobId?: string }) => {
      if (data?.jobId) requeuedJobIds.push(data.jobId);
      return { id: "dup" } as never;
    },
  );
  t.mock.method(downloadQueue, "getJobs", async (types: string[]) => {
    if (types[0] === "paused") {
      return [
        {
          id: pausedJobId,
          data: { jobId: pausedJobId },
          remove: async () => {
            removedFromPaused = true;
          },
        },
      ] as never;
    }
    return [] as never;
  });

  try {
    await reconcileDownloadJobsOnStartup();
    assert.equal(
      requeuedJobIds.includes(pausedJobId),
      false,
      "paused BullMQ job must not be re-enqueued as a duplicate",
    );

    const removed = await removeBullMqJobsForDownload(pausedJobId);
    assert.equal(removed, 1);
    assert.equal(removedFromPaused, true);
  } finally {
    db.delete(downloadJobs).where(eq(downloadJobs.id, pausedJobId)).run();
  }
});

test("transient retry flushes throttled downloadedItems and outputPath before moving back to QUEUED", async () => {
  const userRoot = FilesService.ensureUserRootDir(testUserId);
  const albumDir = path.join(userRoot, "TransientRetryAlbum");
  fs.mkdirSync(albumDir, { recursive: true });
  const f1 = path.join(albumDir, "01.jpg");
  const f2 = path.join(albumDir, "02.jpg");
  fs.writeFileSync(f1, "a");
  fs.writeFileSync(f2, "b");

  const flakyGdl = createMockBinary(
    "gallery-dl-transient-flush",
    `
      process.stdout.write(${JSON.stringify(f1)} + "\\n");
      process.stdout.write(${JSON.stringify(f2)} + "\\n");
      process.stderr.write("[pixiv][error] Connection reset by peer\\n");
      process.exit(1);
    `,
  );
  const prevGdl = CONFIG.GALLERYDL_BIN;
  CONFIG.GALLERYDL_BIN = flakyGdl;

  const jobId = insertJob("https://pixiv.net/artworks/444555", DownloadEngine.GALLERYDL);

  try {
    await assert.rejects(() =>
      processDownloadJob({
        data: {
          jobId,
          userId: testUserId,
          url: "https://pixiv.net/artworks/444555",
          engine: DownloadEngine.GALLERYDL,
          targetSubPath: "",
        },
        attemptsMade: 0,
        opts: { attempts: 3 },
      }),
    );

    const row = db
      .select()
      .from(downloadJobs)
      .where(eq(downloadJobs.id, jobId))
      .get()!;
    assert.equal(row.status, DownloadStatus.QUEUED);
    assert.equal(row.downloadedItems, 2);
    assert.equal(row.outputPath, "TransientRetryAlbum/02.jpg");
  } finally {
    CONFIG.GALLERYDL_BIN = prevGdl;
  }
});

test("downloadLogStore.markCompleted notifies completion listeners for SSE stream termination", () => {
  const logJobId = `log-complete-${crypto.randomUUID()}`;
  const receivedLines: string[] = [];
  let completedStatus: string | null = null;

  const unsubscribe = downloadLogStore.subscribe(
    logJobId,
    (entry) => receivedLines.push(entry.text),
    (status) => {
      completedStatus = status;
    },
  );

  downloadLogStore.append(logJobId, "system", "Running download");
  downloadLogStore.markCompleted(logJobId, DownloadStatus.COMPLETED);

  assert.deepEqual(receivedLines, ["Running download"]);
  assert.equal(completedStatus, DownloadStatus.COMPLETED);

  unsubscribe();
  downloadLogStore.clear(logJobId);
});

test("cancelling a download terminates spawned grandchild processes (process-group kill)", async () => {
  if (process.platform === "win32") return;

  const pidFile = path.join(tempRoot, `grandchild-${crypto.randomUUID()}.pid`);
  const parentBin = createMockBinary(
    "yt-dlp-spawns-grandchild",
    `
      const { spawn } = require("child_process");
      const fs = require("fs");
      const grand = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], {
        stdio: "ignore",
      });
      fs.writeFileSync(${JSON.stringify(pidFile)}, String(grand.pid));
      setInterval(() => {}, 1000);
    `,
  );

  const prevYt = CONFIG.YTDLP_BIN;
  CONFIG.YTDLP_BIN = parentBin;
  const jobId = insertJob("https://example.com/grandchild-kill", DownloadEngine.YTDLP);

  try {
    const runPromise = processDownloadJob({
      data: {
        jobId,
        userId: testUserId,
        url: "https://example.com/grandchild-kill",
        engine: DownloadEngine.YTDLP,
        targetSubPath: "",
      },
      attemptsMade: 0,
      opts: { attempts: 1 },
    });

    // Wait until grandchild PID file is written
    for (let i = 0; i < 40 && !fs.existsSync(pidFile); i++) {
      await new Promise((r) => setTimeout(r, 25));
    }
    assert.equal(fs.existsSync(pidFile), true, "grandchild pid file should exist");
    const grandPid = Number(fs.readFileSync(pidFile, "utf8").trim());
    assert.ok(Number.isFinite(grandPid) && grandPid > 0);

    cancelActiveDownload(jobId);
    await runPromise;

    // Give kernel a brief moment to reap the process group
    await new Promise((r) => setTimeout(r, 80));
    let stillAlive = true;
    try {
      process.kill(grandPid, 0);
    } catch {
      stillAlive = false;
    }
    assert.equal(stillAlive, false, "grandchild process should be terminated with parent group");
  } finally {
    CONFIG.YTDLP_BIN = prevYt;
    clearCancelledDownloadFlag(jobId);
  }
});
