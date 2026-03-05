import "dotenv/config";
import { loadConfig } from "./config.js";
import { MoodleClient } from "./clients/moodle-client.js";
import { GoogleCalendarClient } from "./clients/google-calendar-client.js";
import { SyncEngine } from "./core/sync-engine.js";
import { StateStore } from "./store/state-store.js";
import { runDaemon, runOnce } from "./sync-worker.js";
import { logger } from "./utils/logger.js";

async function main(): Promise<void> {
  const command = process.argv[2] ?? "sync:once";
  const config = loadConfig();

  const moodleClient = new MoodleClient(
    config.moodle.baseUrl,
    config.moodle.username,
    config.moodle.password,
    config.moodle.service
  );

  const googleClient = new GoogleCalendarClient({
    clientId: config.google.clientId,
    clientSecret: config.google.clientSecret,
    refreshToken: config.google.refreshToken,
    calendarId: config.google.calendarId,
    timezone: config.google.timezone,
    noDueColorId: config.google.noDueColorId,
    cancelMode: config.sync.cancelMode
  });

  const stateStore = new StateStore(config.stateDbPath);
  const engine = new SyncEngine({
    baseUrl: config.moodle.baseUrl,
    moodleClient,
    googleClient,
    stateStore,
    logger
  });

  if (command === "sync:daemon") {
    await runDaemon(engine, config.sync.intervalMinutes, logger);
    return;
  }

  if (command === "sync:once") {
    await runOnce(engine);
    return;
  }

  throw new Error(`Unknown command: ${command}`);
}

main().catch((error) => {
  logger.error("cli.failed", {
    error: error instanceof Error ? error.message : String(error)
  });
  process.exitCode = 1;
});