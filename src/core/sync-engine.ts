import { randomUUID } from "node:crypto";
import { runSync } from "./run-sync.js";
import { SystemClock } from "./system-clock.js";
import type {
  AssignmentSource,
  CalendarTarget,
  Clock,
  RunLockRepository,
  StateRepository
} from "./ports.js";
import type { Logger, RunSummaryRecord } from "../types.js";

interface SyncEngineOptions {
  baseUrl: string;
  source: AssignmentSource;
  target: CalendarTarget;
  stateRepository: StateRepository;
  logger: Logger;
  lockRepository?: RunLockRepository;
  clock?: Clock;
  lockHeartbeatMs?: number;
}

export class SyncEngine {
  private readonly baseUrl: string;
  private readonly source: AssignmentSource;
  private readonly target: CalendarTarget;
  private readonly stateRepository: StateRepository;
  private readonly logger: Logger;
  private readonly lockRepository?: RunLockRepository;
  private readonly clock: Clock;
  private readonly lockHeartbeatMs: number;

  constructor(options: SyncEngineOptions) {
    this.baseUrl = options.baseUrl;
    this.source = options.source;
    this.target = options.target;
    this.stateRepository = options.stateRepository;
    this.logger = options.logger;
    this.lockRepository = options.lockRepository;
    this.clock = options.clock ?? new SystemClock();
    this.lockHeartbeatMs = options.lockHeartbeatMs ?? 30_000;
  }

  async runSync(): Promise<RunSummaryRecord> {
    const runId = randomUUID();
    const startedAt = this.clock.now().toISOString();
    const context = {
      runId,
      logger: this.logger.child({ runId }),
      clock: this.clock
    };

    const lock = this.lockRepository ? await this.lockRepository.acquire(runId, context) : null;
    if (this.lockRepository && !lock) {
      const summary: RunSummaryRecord = {
        runId,
        startedAt,
        finishedAt: startedAt,
        durationMs: 0,
        totalFetched: 0,
        created: 0,
        updated: 0,
        cancelled: 0,
        skipped: 0,
        noDue: 0,
        errors: 0,
        fatal: false,
        partialFailures: false,
        lastErrorCode: null
      };
      await this.stateRepository.saveRunSummary(summary);
      context.logger.warn("sync.lock_unavailable", {});
      return summary;
    }

    const heartbeatId =
      lock && this.lockRepository
        ? setInterval(() => {
            void this.lockRepository?.heartbeat(lock.token, context);
          }, this.lockHeartbeatMs)
        : null;

    try {
      return await runSync({
        baseUrl: this.baseUrl,
        source: this.source,
        target: this.target,
        stateRepository: this.stateRepository,
        context
      });
    } finally {
      if (heartbeatId) {
        clearInterval(heartbeatId);
      }
      if (lock && this.lockRepository) {
        await this.lockRepository.release(lock.token, context);
      }
    }
  }
}
