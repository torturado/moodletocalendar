import { google, calendar_v3 } from "googleapis";
import type { CalendarTarget, Clock, ManagedCalendarEvent, RunContext } from "../core/ports.js";
import { ExternalServiceError } from "../core/external-error.js";
import { withRetry } from "../core/retry.js";
import type { CancelMode, NormalizedAssignment } from "../types.js";

interface GoogleCalendarTargetOptions {
  clientId: string;
  clientSecret: string;
  refreshToken: string;
  calendarId: string;
  timezone: string;
  noDueColorId: string;
  cancelMode: CancelMode;
  timeoutMs: number;
  retryMaxAttempts: number;
  retryBaseMs: number;
  clock: Clock;
}

const SOURCE_SYSTEM_KEY = "sourceSystem";
const SOURCE_SYSTEM_VALUE = "moodle";
const SOURCE_ID_KEY = "sourceId";

export class GoogleCalendarTarget implements CalendarTarget {
  private readonly calendar: calendar_v3.Calendar;
  private readonly calendarId: string;
  private readonly timezone: string;
  private readonly noDueColorId: string;
  private readonly cancelMode: CancelMode;
  private readonly timeoutMs: number;
  private readonly retryMaxAttempts: number;
  private readonly retryBaseMs: number;
  private readonly clock: Clock;

  constructor(options: GoogleCalendarTargetOptions) {
    const auth = new google.auth.OAuth2(options.clientId, options.clientSecret);
    auth.setCredentials({ refresh_token: options.refreshToken });
    this.calendar = google.calendar({ version: "v3", auth });
    this.calendarId = options.calendarId;
    this.timezone = options.timezone;
    this.noDueColorId = options.noDueColorId;
    this.cancelMode = options.cancelMode;
    this.timeoutMs = options.timeoutMs;
    this.retryMaxAttempts = options.retryMaxAttempts;
    this.retryBaseMs = options.retryBaseMs;
    this.clock = options.clock;
  }

  async listManagedEvents(context?: RunContext): Promise<Map<string, ManagedCalendarEvent>> {
    const out = new Map<string, ManagedCalendarEvent>();
    let pageToken: string | undefined;

    do {
      const res = await this.executeWithRetry(
        async () =>
          this.calendar.events.list({
            calendarId: this.calendarId,
            maxResults: 2500,
            pageToken,
            privateExtendedProperty: [`${SOURCE_SYSTEM_KEY}=${SOURCE_SYSTEM_VALUE}`],
            showDeleted: false
          }),
        "google.listManagedEvents",
        context
      );

      for (const event of res.data.items ?? []) {
        const sourceId = event.extendedProperties?.private?.[SOURCE_ID_KEY];
        if (sourceId && event.id) {
          out.set(sourceId, toManagedCalendarEvent(event));
        }
      }
      pageToken = res.data.nextPageToken ?? undefined;
    } while (pageToken);

    return out;
  }

  async getEventById(eventId: string, context?: RunContext): Promise<ManagedCalendarEvent | null> {
    try {
      const res = await this.executeWithRetry(
        async () =>
          this.calendar.events.get({
            calendarId: this.calendarId,
            eventId
          }),
        "google.getEventById",
        context
      );
      return res.data.id ? toManagedCalendarEvent(res.data) : null;
    } catch (error) {
      if (isMissingGoogleEvent(error)) {
        return null;
      }
      throw error;
    }
  }

  async upsertEvent(
    assignment: NormalizedAssignment,
    existingEventId?: string,
    context?: RunContext
  ): Promise<ManagedCalendarEvent> {
    const resource = this.toEvent(assignment);

    if (existingEventId) {
      try {
        const updated = await this.executeWithRetry(
          async () =>
            this.calendar.events.patch({
              calendarId: this.calendarId,
              eventId: existingEventId,
              requestBody: resource
            }),
          "google.patchEvent",
          context,
          { sourceId: assignment.sourceId }
        );

        if (!updated.data.id) {
          throw new ExternalServiceError(`Google event ID missing for ${assignment.sourceId}`, {
            code: "google_missing_event_id"
          });
        }

        return toManagedCalendarEvent(updated.data, assignment.sourceId);
      } catch (error) {
        if (!isMissingGoogleEvent(error)) {
          throw error;
        }
      }
    }

    const inserted = await this.executeWithRetry(
      async () =>
        this.calendar.events.insert({
          calendarId: this.calendarId,
          requestBody: resource
        }),
      "google.insertEvent",
      context,
      { sourceId: assignment.sourceId }
    );

    if (!inserted.data.id) {
      throw new ExternalServiceError(`Google event ID missing for ${assignment.sourceId}`, {
        code: "google_missing_event_id"
      });
    }

    return toManagedCalendarEvent(inserted.data, assignment.sourceId);
  }

  async cancelEvent(eventId: string, context?: RunContext): Promise<void> {
    if (this.cancelMode === "delete") {
      await this.executeWithRetry(
        async () =>
          this.calendar.events.delete({
            calendarId: this.calendarId,
            eventId
          }),
        "google.deleteEvent",
        context
      );
      return;
    }

    await this.executeWithRetry(
      async () =>
        this.calendar.events.patch({
          calendarId: this.calendarId,
          eventId,
          requestBody: {
            status: "cancelled"
          }
        }),
      "google.cancelEvent",
      context
    );
  }

  async verifyAccess(context?: RunContext): Promise<void> {
    await this.executeWithRetry(
      async () =>
        this.calendar.events.list({
          calendarId: this.calendarId,
          maxResults: 1
        }),
      "google.verifyAccess",
      context
    );
  }

  private async executeWithRetry<T>(
    operation: () => Promise<T>,
    operationName: string,
    context?: RunContext,
    meta?: Record<string, unknown>
  ): Promise<T> {
    return withRetry(
      async () => {
        try {
          return await promiseWithTimeout(operation(), this.timeoutMs);
        } catch (error) {
          throw toGoogleError(error);
        }
      },
      {
        maxAttempts: this.retryMaxAttempts,
        baseDelayMs: this.retryBaseMs,
        clock: this.clock,
        context,
        operation: operationName,
        shouldRetry: isRetryableGoogleError,
        meta
      }
    );
  }

  private toEvent(assignment: NormalizedAssignment): calendar_v3.Schema$Event {
    const isNoDue = !assignment.dueAt;
    const descriptionLines = [
      `Asignatura: ${assignment.courseName}`,
      assignment.description ? `Descripción: ${assignment.description}` : "",
      `Enlace Moodle: ${assignment.url}`,
      isNoDue ? "Nota: tarea sin deadline en Moodle" : ""
    ].filter(Boolean);

    const base: calendar_v3.Schema$Event = {
      summary: isNoDue
        ? `[SIN FECHA] ${assignment.courseName} - ${assignment.title}`
        : `${assignment.courseName} - ${assignment.title}`,
      description: descriptionLines.join("\n"),
      extendedProperties: {
        private: {
          [SOURCE_SYSTEM_KEY]: SOURCE_SYSTEM_VALUE,
          [SOURCE_ID_KEY]: assignment.sourceId
        }
      },
      source: {
        title: "Moodle",
        url: assignment.url
      }
    };

    if (isNoDue) {
      const today = this.clock.now();
      const startDate = today.toISOString().slice(0, 10);
      const tomorrow = new Date(today.getTime() + 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
      base.start = { date: startDate };
      base.end = { date: tomorrow };
      base.colorId = this.noDueColorId;
      return base;
    }

    if (!assignment.dueAt) {
      throw new ExternalServiceError(`Assignment ${assignment.sourceId} has no due date for a dated event`, {
        code: "google_missing_due_date"
      });
    }

    const start = new Date(assignment.dueAt);
    const end = new Date(start.getTime() + 30 * 60 * 1000);
    base.start = {
      dateTime: start.toISOString(),
      timeZone: this.timezone
    };
    base.end = {
      dateTime: end.toISOString(),
      timeZone: this.timezone
    };
    return base;
  }
}

function toManagedCalendarEvent(
  event: calendar_v3.Schema$Event,
  sourceIdOverride?: string
): ManagedCalendarEvent {
  return {
    id: event.id ?? "missing-id",
    sourceId: sourceIdOverride ?? event.extendedProperties?.private?.[SOURCE_ID_KEY] ?? "unknown-source",
    status: event.status ?? "confirmed",
    raw: event
  };
}

function toGoogleError(error: unknown): ExternalServiceError {
  if (error instanceof ExternalServiceError) {
    return error;
  }

  const maybeStatus =
    typeof error === "object" && error !== null && "status" in error && typeof error.status === "number"
      ? error.status
      : typeof error === "object" &&
          error !== null &&
          "response" in error &&
          typeof error.response === "object" &&
          error.response !== null &&
          "status" in error.response &&
          typeof error.response.status === "number"
        ? error.response.status
        : undefined;

  if (maybeStatus !== undefined) {
    return new ExternalServiceError(`Google API request failed (${maybeStatus})`, {
      code: `google_http_${maybeStatus}`,
      status: maybeStatus,
      retryable: maybeStatus === 401 || maybeStatus === 429 || maybeStatus >= 500
    });
  }

  if (error instanceof Error && error.name === "AbortError") {
    return new ExternalServiceError("Google request timed out", {
      code: "google_timeout",
      retryable: true
    });
  }

  return new ExternalServiceError(error instanceof Error ? error.message : "Google request failed", {
    code: "google_request_failed",
    retryable: true
  });
}

function isRetryableGoogleError(error: unknown): boolean {
  return error instanceof ExternalServiceError ? error.retryable : error instanceof Error;
}

function isMissingGoogleEvent(error: unknown): boolean {
  return error instanceof ExternalServiceError && (error.status === 404 || error.status === 410);
}

async function promiseWithTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  return await new Promise<T>((resolve, reject) => {
    const timeoutId = setTimeout(() => {
      reject(
        new ExternalServiceError(`Google request timed out after ${timeoutMs}ms`, {
          code: "google_timeout",
          retryable: true
        })
      );
    }, timeoutMs);

    promise.then(
      (value) => {
        clearTimeout(timeoutId);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timeoutId);
        reject(error instanceof Error ? error : new Error(String(error)));
      }
    );
  });
}
