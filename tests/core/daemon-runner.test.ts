import { describe, expect, it, vi } from "vitest";
import { DaemonRunner } from "../../src/sync-worker.js";
import type { Clock } from "../../src/core/ports.js";
import type { Logger, RunSummaryRecord } from "../../src/types.js";

class ManualClock implements Clock {
  readonly sleeps: number[] = [];
  private wakeSleep: (() => void) | null = null;

  now(): Date {
    return new Date("2026-03-07T12:00:00.000Z");
  }

  sleep(ms: number): Promise<void> {
    this.sleeps.push(ms);
    return new Promise<void>((resolve) => {
      this.wakeSleep = resolve;
    });
  }

  wake(): void {
    this.wakeSleep?.();
    this.wakeSleep = null;
  }
}

function createLogger(): Logger {
  return {
    child(bindings) {
      return createLoggerWithBindings(bindings);
    },
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn()
  };
}

function createLoggerWithBindings(bindings: Record<string, unknown>): Logger {
  return {
    child(extra) {
      return createLoggerWithBindings({ ...bindings, ...extra });
    },
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn()
  };
}

describe("DaemonRunner", () => {
  it("runs immediately and then waits for the configured interval", async () => {
    const clock = new ManualClock();
    const runSync = vi.fn<() => Promise<RunSummaryRecord>>().mockResolvedValue({
      runId: "run-1",
      startedAt: "2026-03-07T12:00:00.000Z",
      finishedAt: "2026-03-07T12:00:05.000Z",
      durationMs: 5_000,
      totalFetched: 1,
      created: 1,
      updated: 0,
      cancelled: 0,
      skipped: 0,
      noDue: 0,
      errors: 0,
      fatal: false,
      partialFailures: false,
      lastErrorCode: null
    });

    const runner = new DaemonRunner({
      intervalMinutes: 10,
      jitterSeconds: 0,
      clock,
      logger: createLogger(),
      runSync
    });

    const startPromise = runner.start();
    await vi.waitFor(() => {
      expect(runSync).toHaveBeenCalledTimes(1);
      expect(clock.sleeps).toEqual([600_000]);
    });

    const stopPromise = runner.stop();
    clock.wake();
    await startPromise;
    await stopPromise;
  });

  it("waits for the in-flight sync before stopping", async () => {
    const clock = new ManualClock();
    let releaseRun: (() => void) | null = null;
    const runSync = vi.fn(
      () =>
        new Promise<RunSummaryRecord>((resolve) => {
          releaseRun = () =>
            resolve({
              runId: "run-1",
              startedAt: "2026-03-07T12:00:00.000Z",
              finishedAt: "2026-03-07T12:00:05.000Z",
              durationMs: 5_000,
              totalFetched: 1,
              created: 1,
              updated: 0,
              cancelled: 0,
              skipped: 0,
              noDue: 0,
              errors: 0,
              fatal: false,
              partialFailures: false,
              lastErrorCode: null
            });
        })
    );

    const runner = new DaemonRunner({
      intervalMinutes: 10,
      jitterSeconds: 0,
      clock,
      logger: createLogger(),
      runSync
    });

    const startPromise = runner.start();
    await Promise.resolve();
    const stopPromise = runner.stop();

    expect(runSync).toHaveBeenCalledTimes(1);

    releaseRun?.();
    await stopPromise;
    await startPromise;
  });
});
