import { SystemClock } from "../core/system-clock.js";
import { GoogleCalendarTarget } from "../infrastructure/google-calendar-target.js";
import type { CancelMode } from "../types.js";

interface GoogleCalendarClientOptions {
  clientId: string;
  clientSecret: string;
  refreshToken: string;
  calendarId: string;
  timezone: string;
  noDueColorId: string;
  cancelMode: CancelMode;
}

export class GoogleCalendarClient extends GoogleCalendarTarget {
  constructor(options: GoogleCalendarClientOptions) {
    super({
      ...options,
      timeoutMs: 15_000,
      retryMaxAttempts: 3,
      retryBaseMs: 500,
      clock: new SystemClock()
    });
  }
}
