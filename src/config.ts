import { z } from "zod";
import type { CancelMode, LogLevel } from "./types.js";

const envSchema = z.object({
  MOODLE_BASE_URL: z.string().url(),
  MOODLE_USERNAME: z.string().min(1),
  MOODLE_PASSWORD: z.string().min(1),
  MOODLE_SERVICE: z.string().min(1).default("moodle_mobile_app"),
  MOODLE_REQUEST_TIMEOUT_MS: z.coerce.number().int().min(1).default(15_000),
  GOOGLE_CLIENT_ID: z.string().min(1),
  GOOGLE_CLIENT_SECRET: z.string().min(1),
  GOOGLE_REFRESH_TOKEN: z.string().min(1),
  GOOGLE_CALENDAR_ID: z.string().min(1).default("primary"),
  GOOGLE_TIMEZONE: z.string().min(1).default("Europe/Madrid"),
  GOOGLE_REQUEST_TIMEOUT_MS: z.coerce.number().int().min(1).default(15_000),
  SYNC_INTERVAL_MINUTES: z.coerce.number().int().min(1).default(360),
  SYNC_RETRY_MAX_ATTEMPTS: z.coerce.number().int().min(1).default(3),
  SYNC_RETRY_BASE_MS: z.coerce.number().int().min(1).default(500),
  SYNC_JITTER_SECONDS: z.coerce.number().int().min(0).default(15),
  NO_DUE_COLOR_ID: z.string().min(1).default("8"),
  CANCEL_MODE: z.enum(["cancel", "delete"]).default("cancel"),
  STATE_DB_PATH: z.string().min(1).default(".state/moodle-sync.db"),
  LOCK_STALE_MINUTES: z.coerce.number().int().min(1).default(30),
  LOG_LEVEL: z.enum(["debug", "info", "warn", "error"]).default("info")
});

export interface AppConfig {
  moodle: {
    baseUrl: string;
    username: string;
    password: string;
    service: string;
    requestTimeoutMs: number;
  };
  google: {
    clientId: string;
    clientSecret: string;
    refreshToken: string;
    calendarId: string;
    timezone: string;
    noDueColorId: string;
    requestTimeoutMs: number;
  };
  sync: {
    intervalMinutes: number;
    cancelMode: CancelMode;
    retryMaxAttempts: number;
    retryBaseMs: number;
    jitterSeconds: number;
    lockStaleMinutes: number;
  };
  logging: {
    level: LogLevel;
  };
  stateDbPath: string;
}

export function loadConfig(): AppConfig {
  const parsed = envSchema.parse(process.env);

  return {
    moodle: {
      baseUrl: parsed.MOODLE_BASE_URL,
      username: parsed.MOODLE_USERNAME,
      password: parsed.MOODLE_PASSWORD,
      service: parsed.MOODLE_SERVICE,
      requestTimeoutMs: parsed.MOODLE_REQUEST_TIMEOUT_MS
    },
    google: {
      clientId: parsed.GOOGLE_CLIENT_ID,
      clientSecret: parsed.GOOGLE_CLIENT_SECRET,
      refreshToken: parsed.GOOGLE_REFRESH_TOKEN,
      calendarId: parsed.GOOGLE_CALENDAR_ID,
      timezone: parsed.GOOGLE_TIMEZONE,
      noDueColorId: parsed.NO_DUE_COLOR_ID,
      requestTimeoutMs: parsed.GOOGLE_REQUEST_TIMEOUT_MS
    },
    sync: {
      intervalMinutes: parsed.SYNC_INTERVAL_MINUTES,
      cancelMode: parsed.CANCEL_MODE,
      retryMaxAttempts: parsed.SYNC_RETRY_MAX_ATTEMPTS,
      retryBaseMs: parsed.SYNC_RETRY_BASE_MS,
      jitterSeconds: parsed.SYNC_JITTER_SECONDS,
      lockStaleMinutes: parsed.LOCK_STALE_MINUTES
    },
    logging: {
      level: parsed.LOG_LEVEL
    },
    stateDbPath: parsed.STATE_DB_PATH
  };
}
