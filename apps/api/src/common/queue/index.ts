import { Redis } from "ioredis";
import { Queue } from "bullmq";
import { CONFIG, redactUrlCredentials } from "../config/index.js";
import { createScopedLogger } from "../logger/index.js";

const log = createScopedLogger("Queue");

let redisClient: Redis | null = null;

function resolveRedisFamily(): number {
  if (
    CONFIG.REDIS_URL.includes("[::") ||
    CONFIG.REDIS_FAMILY === 6 ||
    CONFIG.REDIS_FAMILY === 0
  ) {
    return Number.isFinite(CONFIG.REDIS_FAMILY) ? CONFIG.REDIS_FAMILY : 0;
  }
  return 4;
}

/**
 * Creates a dedicated ioredis connection suitable for BullMQ Worker / Queue.
 * BullMQ requires Workers not to share a connection instance with Queues
 * because Workers issue blocking Redis commands (BZPOPMIN / XREAD BLOCK).
 */
export function createRedisConnection(label = "client"): Redis {
  const family = resolveRedisFamily();
  const client = new Redis(CONFIG.REDIS_URL, {
    maxRetriesPerRequest: null,
    enableReadyCheck: false,
    lazyConnect: CONFIG.NODE_ENV === "test",
    family,
    ...(CONFIG.NODE_ENV === "test" ? { retryStrategy: () => null } : {}),
  });

  client.on("error", (err) => {
    log.error(
      {
        label,
        url: redactUrlCredentials(CONFIG.REDIS_URL),
        host: client.options.host,
        port: client.options.port,
        family,
        err: err.message,
      },
      "Redis connection error",
    );
  });

  client.on("connect", () => {
    log.info(
      { label, url: redactUrlCredentials(CONFIG.REDIS_URL), family },
      "Connected successfully to Redis",
    );
  });

  return client;
}

export function getRedisConnection(): Redis {
  if (!redisClient) {
    redisClient = createRedisConnection("queue");
  }
  return redisClient;
}

const connection = getRedisConnection();

export const DOWNLOAD_PROCESSING_QUEUE = "download-processing-queue";

export const downloadQueue = new Queue(DOWNLOAD_PROCESSING_QUEUE, {
  connection,
  prefix: CONFIG.BULLMQ_PREFIX,
  defaultJobOptions: {
    attempts: 3,
    backoff: { type: "exponential", delay: 5000 },
    removeOnComplete: 200,
    removeOnFail: 200,
  },
});
