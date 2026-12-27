import http from "node:http";
import { mkdirSync } from "node:fs";
import {
  CONFIG,
  redactUrlCredentials,
  resolveDownloadsRootDir,
} from "./common/config/index.js";
import app from "./app.js";
import { runMigrations, sqlite } from "./common/db/index.js";
import { SettingsService } from "./features/settings/service/settings.service.js";
import {
  closeDownloadWorker,
  reconcileDownloadJobsOnStartup,
  startDownloadWorker,
} from "./features/downloads/workers/download.worker.js";
import {
  startWatchScheduler,
  stopWatchScheduler,
} from "./features/watches/workers/watch.scheduler.js";
import { downloadQueue, getRedisConnection } from "./common/queue/index.js";
import { sseManager } from "./common/sse/sse-manager.js";
import { createScopedLogger } from "./common/logger/index.js";
import { withTimeout } from "./common/utils/async.utils.js";

const log = createScopedLogger("Bootstrap");

async function bootstrap() {
  const server = http.createServer(app);

  log.info(
    {
      nodeEnv: CONFIG.NODE_ENV,
      port: CONFIG.PORT,
      databaseUrl: CONFIG.DATABASE_URL,
      downloadsDir: resolveDownloadsRootDir(),
      redisUrl: redactUrlCredentials(CONFIG.REDIS_URL),
      redisFamily: CONFIG.REDIS_FAMILY,
    },
    "Loaded runtime configuration",
  );

  // 1. Ensure downloads root exists and auto-apply database schema migrations
  mkdirSync(resolveDownloadsRootDir(), { recursive: true });
  runMigrations();

  // 2. Load persisted worker settings & start BullMQ Queue Workers
  const bootSettings = await SettingsService.getSettings();
  try {
    startDownloadWorker(bootSettings.downloadConcurrency);
    log.info(
      { downloadConcurrency: bootSettings.downloadConcurrency },
      "BullMQ download worker started",
    );
    void reconcileDownloadJobsOnStartup();
    startWatchScheduler();
  } catch (err: unknown) {
    log.error(
      { err },
      "Failed to initialize BullMQ download worker (Redis might be offline)",
    );
  }

  // 3. Start HTTP Server
  server.listen(CONFIG.PORT, () => {
    log.info(
      `API Server running at http://localhost:${CONFIG.PORT}${CONFIG.API_PREFIX}`,
    );
    log.info(
      `Health check available at http://localhost:${CONFIG.PORT}${CONFIG.API_PREFIX}/health`,
    );
    log.info(
      `Server-Sent Events at http://localhost:${CONFIG.PORT}${CONFIG.API_PREFIX}/events`,
    );
  });

  // Graceful Shutdown
  let isShuttingDown = false;
  const shutdown = async (signal: string) => {
    if (isShuttingDown) return;
    isShuttingDown = true;
    log.info({ signal }, "Shutting down gracefully...");

    const forceExitTimer = setTimeout(() => {
      log.warn({ signal }, "Graceful shutdown timed out; closing SQLite and exiting");
      try {
        sqlite.close();
      } catch {
        // ignore sqlite close error
      }
      process.exit(1);
    }, 14_000);
    forceExitTimer.unref();

    sseManager.destroy();
    stopWatchScheduler();
    server.close(async () => {
      await closeDownloadWorker();
      await withTimeout(downloadQueue.close().catch(() => {}), 2000, undefined);
      try {
        const redis = getRedisConnection();
        const quitOk = await withTimeout(
          redis
            .quit()
            .then(() => true)
            .catch(() => false),
          2000,
          false,
        );
        if (!quitOk) {
          redis.disconnect();
        }
      } catch {
        // ignore redis quit error
      }
      try {
        sqlite.close();
      } catch {
        // ignore sqlite close error
      }
      clearTimeout(forceExitTimer);
      log.info("Server closed successfully");
      process.exit(0);
    });
    server.closeAllConnections?.();
  };

  process.on("SIGINT", () => shutdown("SIGINT"));
  process.on("SIGTERM", () => shutdown("SIGTERM"));
}

process.on("unhandledRejection", (reason: unknown) => {
  log.error({ err: reason }, "Unhandled Promise Rejection");
});

bootstrap().catch((err) => {
  log.fatal({ err }, "Fatal startup error");
  process.exit(1);
});
