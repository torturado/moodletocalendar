import type { Logger } from "./types.js";
import { SyncEngine } from "./core/sync-engine.js";

export async function runOnce(engine: SyncEngine): Promise<void> {
  await engine.runSync();
}

export async function runDaemon(engine: SyncEngine, intervalMinutes: number, logger: Logger): Promise<void> {
  const intervalMs = intervalMinutes * 60 * 1000;
  let running = false;

  const tick = async (): Promise<void> => {
    if (running) {
      logger.warn("sync.tick_skipped", { reason: "previous run still running" });
      return;
    }
    running = true;
    try {
      await engine.runSync();
    } finally {
      running = false;
    }
  };

  await tick();
  setInterval(() => {
    void tick();
  }, intervalMs);

  logger.info("daemon.started", { intervalMinutes });
}

