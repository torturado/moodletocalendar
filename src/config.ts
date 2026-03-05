import { z } from "zod";
import type { CancelMode } from "./types.js";

const envSchema = z.object({
  MOODLE_BASE_URL: z.string().url(),
  MOODLE_USERNAME: z.string().min(1),
  MOODLE_PASSWORD: z.string().min(1),
  MOODLE_SERVICE: z.string().min(1).default("moodle_mobile_app"),
  GOOGLE_CLIENT_ID: z.string().min(1),
  GOOGLE_CLIENT_SECRET: z.string().min(1),
  GOOGLE_REFRESH_TOKEN: z.string().min(1),
  GOOGLE_CALENDAR_ID: z.string().min(1).default("primary"),
  GOOGLE_TIMEZONE: z.string().min(1).default("Europe/Madrid"),
  SYNC_INTERVAL_MINUTES: z.coerce.number().int().min(1).default(360),
  NO_DUE_COLOR_ID: z.string().min(1).default("8"),
  CANCEL_MODE: z.enum(["cancel", "delete"]).default("cancel"),
  STATE_DB_PATH: z.string().min(1).default(".state/moodle-sync.db")
});

export interface AppConfig {
  moodle: {
    baseUrl: string;
    username: string;
    password: string;
    service: string;
  };
  google: {
    clientId: string;
    clientSecret: string;
    refreshToken: string;
    calendarId: string;
    timezone: string;
    noDueColorId: string;
  };
  sync: {
    intervalMinutes: number;
    cancelMode: CancelMode;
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
      service: parsed.MOODLE_SERVICE
    },
    google: {
      clientId: parsed.GOOGLE_CLIENT_ID,
      clientSecret: parsed.GOOGLE_CLIENT_SECRET,
      refreshToken: parsed.GOOGLE_REFRESH_TOKEN,
      calendarId: parsed.GOOGLE_CALENDAR_ID,
      timezone: parsed.GOOGLE_TIMEZONE,
      noDueColorId: parsed.NO_DUE_COLOR_ID
    },
    sync: {
      intervalMinutes: parsed.SYNC_INTERVAL_MINUTES,
      cancelMode: parsed.CANCEL_MODE
    },
    stateDbPath: parsed.STATE_DB_PATH
  };
}