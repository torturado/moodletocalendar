import "dotenv/config";
import { loadConfig } from "./config.js";
import { SyncEngine } from "./core/sync-engine.js";
import { SystemClock } from "./core/system-clock.js";
import { GoogleCalendarTarget } from "./infrastructure/google-calendar-target.js";
import { MoodleAssignmentSource } from "./infrastructure/moodle-source.js";
import { SqliteRunLockRepository } from "./infrastructure/sqlite-run-lock.js";
import { SqliteStateRepository } from "./infrastructure/sqlite-state-store.js";
import { runDaemon, runOnce } from "./sync-worker.js";
import { createLogger } from "./utils/logger.js";

function buildRuntime() {
  const config = loadConfig();
  const clock = new SystemClock();
  const logger = createLogger(config.logging.level);

  const source = new MoodleAssignmentSource({
    baseUrl: config.moodle.baseUrl,
    username: config.moodle.username,
    password: config.moodle.password,
    service: config.moodle.service,
    timeoutMs: config.moodle.requestTimeoutMs,
    retryMaxAttempts: config.sync.retryMaxAttempts,
    retryBaseMs: config.sync.retryBaseMs,
    clock
  });

  const target = new GoogleCalendarTarget({
    clientId: config.google.clientId,
    clientSecret: config.google.clientSecret,
    refreshToken: config.google.refreshToken,
    calendarId: config.google.calendarId,
    timezone: config.google.timezone,
    noDueColorId: config.google.noDueColorId,
    cancelMode: config.sync.cancelMode,
    timeoutMs: config.google.requestTimeoutMs,
    retryMaxAttempts: config.sync.retryMaxAttempts,
    retryBaseMs: config.sync.retryBaseMs,
    clock
  });

  const stateRepository = new SqliteStateRepository(config.stateDbPath);
  const lockRepository = new SqliteRunLockRepository(config.stateDbPath, {
    staleMinutes: config.sync.lockStaleMinutes
  });
  const engine = new SyncEngine({
    baseUrl: config.moodle.baseUrl,
    source,
    target,
    stateRepository,
    lockRepository,
    logger,
    clock
  });

  return { config, clock, logger, source, target, stateRepository, engine };
}

async function runDoctor(): Promise<void> {
  const { config, source, target, stateRepository } = buildRuntime();
  await source.verifyAccess();
  await target.verifyAccess();
  const latestRun = await stateRepository.getLatestRunSummary();
  console.log(
    JSON.stringify(
      {
        ok: true,
        stateDbPath: config.stateDbPath,
        latestRun
      },
      null,
      2
    )
  );
}

async function runStatus(): Promise<void> {
  const { config, stateRepository } = buildRuntime();
  const latestRun = await stateRepository.getLatestRunSummary();
  const trackedAssignments = (await stateRepository.getAllStates()).size;
  console.log(
    JSON.stringify(
      {
        stateDbPath: config.stateDbPath,
        trackedAssignments,
        latestRun
      },
      null,
      2
    )
  );
}

async function main(): Promise<void> {
  const command = process.argv[2] ?? "sync:once";
  const { config, logger, engine } = buildRuntime();

  if (command === "sync:daemon") {
    await runDaemon(engine, config.sync.intervalMinutes, logger, {
      jitterSeconds: config.sync.jitterSeconds
    });
    return;
  }

  if (command === "sync:once") {
    await runOnce(engine);
    return;
  }

  if (command === "doctor") {
    await runDoctor();
    return;
  }

  if (command === "status") {
    await runStatus();
    return;
  }

  throw new Error(`Unknown command: ${command}`);
}

main().catch((error) => {
  createLogger().error("cli.failed", {
    error: error instanceof Error ? error.message : String(error)
  });
  process.exitCode = 1;
});
