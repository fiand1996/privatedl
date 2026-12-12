import { createScopedLogger } from "../../../common/logger/index.js";
import { WatchService } from "../service/watch.service.js";

const log = createScopedLogger("WatchScheduler");
const POLL_INTERVAL_MS = 60_000;

let timer: NodeJS.Timeout | null = null;
let runningTick = false;

async function runTick(): Promise<void> {
  if (runningTick) return;
  runningTick = true;
  try {
    const count = await WatchService.processDueWatches();
    if (count > 0) {
      log.info({ triggeredCount: count }, "Triggered due download watches");
    }
  } catch (err) {
    log.error({ err }, "Watch scheduler tick failed");
  } finally {
    runningTick = false;
  }
}

export function startWatchScheduler(): void {
  if (timer) return;
  timer = setInterval(() => {
    void runTick();
  }, POLL_INTERVAL_MS);
  timer.unref?.();
}

export function stopWatchScheduler(): void {
  if (!timer) return;
  clearInterval(timer);
  timer = null;
}
