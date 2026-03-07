import type { Clock } from "./core/ports.js";
import type { Logger, RunSummaryRecord } from "./types.js";

interface SyncRunner {
  runSync(): Promise<RunSummaryRecord>;
}

interface DaemonRunnerOptions {
  intervalMinutes: number;
  jitterSeconds: number;
  clock: Clock;
  logger: Logger;
  runSync: () => Promise<RunSummaryRecord>;
  signalSource?: Pick<NodeJS.Process, "on" | "off">;
}

class SystemClock implements Clock {
  now(): Date {
    return new Date();
  }

  async sleep(ms: number, signal?: AbortSignal): Promise<void> {
    return new Promise<void>((resolve) => {
      const timeoutId = setTimeout(resolve, ms);
      signal?.addEventListener(
        "abort",
        () => {
          clearTimeout(timeoutId);
          resolve();
        },
        { once: true }
      );
    });
  }
}

export class DaemonRunner {
  private readonly intervalMs: number;
  private readonly jitterSeconds: number;
  private readonly clock: Clock;
  private readonly logger: Logger;
  private readonly runSyncFn: () => Promise<RunSummaryRecord>;
  private readonly signalSource?: Pick<NodeJS.Process, "on" | "off">;
  private currentRun: Promise<RunSummaryRecord> | null = null;
  private startPromise: Promise<void> | null = null;
  private stopRequested = false;
  private readonly sleepAbortController = new AbortController();
  private readonly signalHandlers = new Map<string, () => void>();

  constructor(options: DaemonRunnerOptions) {
    this.intervalMs = options.intervalMinutes * 60 * 1000;
    this.jitterSeconds = options.jitterSeconds;
    this.clock = options.clock;
    this.logger = options.logger;
    this.runSyncFn = options.runSync;
    this.signalSource = options.signalSource;
  }

  start(): Promise<void> {
    if (!this.startPromise) {
      this.registerSignals();
      this.startPromise = this.loop();
    }

    return this.startPromise;
  }

  async stop(): Promise<void> {
    this.stopRequested = true;
    this.sleepAbortController.abort();
    await this.currentRun;
    await this.startPromise;
  }

  private async loop(): Promise<void> {
    this.logger.info("daemon.started", {
      intervalMinutes: this.intervalMs / 60_000,
      jitterSeconds: this.jitterSeconds
    });

    try {
      while (!this.stopRequested) {
        await this.tick();
        if (this.stopRequested) {
          break;
        }

        await this.clock.sleep(this.nextSleepMs(), this.sleepAbortController.signal);
      }
    } finally {
      this.unregisterSignals();
    }
  }

  private async tick(): Promise<void> {
    if (this.currentRun) {
      this.logger.warn("sync.tick_skipped", { reason: "previous run still running" });
      return;
    }

    this.currentRun = this.runSyncFn();
    try {
      await this.currentRun;
    } finally {
      this.currentRun = null;
    }
  }

  private nextSleepMs(): number {
    if (this.jitterSeconds <= 0) {
      return this.intervalMs;
    }

    return this.intervalMs + Math.floor(Math.random() * this.jitterSeconds * 1000);
  }

  private registerSignals(): void {
    const signalSource = this.signalSource;
    if (!signalSource) {
      return;
    }

    ["SIGINT", "SIGTERM"].forEach((signal) => {
      const handler = () => {
        void this.stop();
      };
      signalSource.on(signal, handler);
      this.signalHandlers.set(signal, handler);
    });
  }

  private unregisterSignals(): void {
    if (!this.signalSource) {
      return;
    }

    this.signalHandlers.forEach((handler, signal) => {
      this.signalSource?.off(signal, handler);
    });
    this.signalHandlers.clear();
  }
}

export async function runOnce(engine: SyncRunner): Promise<void> {
  await engine.runSync();
}

export async function runDaemon(
  engine: SyncRunner,
  intervalMinutes: number,
  logger: Logger,
  options?: { jitterSeconds?: number; clock?: Clock }
): Promise<void> {
  const runner = new DaemonRunner({
    intervalMinutes,
    jitterSeconds: options?.jitterSeconds ?? 0,
    clock: options?.clock ?? new SystemClock(),
    logger,
    runSync: () => engine.runSync(),
    signalSource: process
  });
  await runner.start();
}

