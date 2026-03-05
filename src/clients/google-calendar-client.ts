import { google, calendar_v3 } from "googleapis";
import type { CancelMode, NormalizedAssignment } from "../types.js";

interface GoogleCalendarClientOptions {
  clientId: string;
  clientSecret: string;
  refreshToken: string;
  calendarId: string;
  timezone: string;
  noDueColorId: string;
  cancelMode: CancelMode;
}

const SOURCE_SYSTEM_KEY = "sourceSystem";
const SOURCE_SYSTEM_VALUE = "moodle";
const SOURCE_ID_KEY = "sourceId";

export class GoogleCalendarClient {
  private readonly calendar: calendar_v3.Calendar;
  private readonly calendarId: string;
  private readonly timezone: string;
  private readonly noDueColorId: string;
  private readonly cancelMode: CancelMode;

  constructor(opts: GoogleCalendarClientOptions) {
    const auth = new google.auth.OAuth2(opts.clientId, opts.clientSecret);
    auth.setCredentials({ refresh_token: opts.refreshToken });
    this.calendar = google.calendar({ version: "v3", auth });
    this.calendarId = opts.calendarId;
    this.timezone = opts.timezone;
    this.noDueColorId = opts.noDueColorId;
    this.cancelMode = opts.cancelMode;
  }

  async listManagedEvents(): Promise<Map<string, calendar_v3.Schema$Event>> {
    const out = new Map<string, calendar_v3.Schema$Event>();
    let pageToken: string | undefined;

    do {
      const res = await this.calendar.events.list({
        calendarId: this.calendarId,
        maxResults: 2500,
        pageToken,
        privateExtendedProperty: [`${SOURCE_SYSTEM_KEY}=${SOURCE_SYSTEM_VALUE}`],
        showDeleted: false
      });

      for (const event of res.data.items ?? []) {
        const sourceId = event.extendedProperties?.private?.[SOURCE_ID_KEY];
        if (sourceId) {
          out.set(sourceId, event);
        }
      }
      pageToken = res.data.nextPageToken ?? undefined;
    } while (pageToken);

    return out;
  }

  async getEventById(eventId: string): Promise<calendar_v3.Schema$Event | null> {
    try {
      const res = await this.calendar.events.get({
        calendarId: this.calendarId,
        eventId
      });
      return res.data;
    } catch {
      return null;
    }
  }

  async upsertEvent(
    assignment: NormalizedAssignment,
    existingEventId?: string
  ): Promise<calendar_v3.Schema$Event> {
    const resource = this.toEvent(assignment);

    if (existingEventId) {
      const updated = await this.calendar.events.patch({
        calendarId: this.calendarId,
        eventId: existingEventId,
        requestBody: resource
      });
      return updated.data;
    }

    const inserted = await this.calendar.events.insert({
      calendarId: this.calendarId,
      requestBody: resource
    });
    return inserted.data;
  }

  async cancelEvent(eventId: string): Promise<void> {
    if (this.cancelMode === "delete") {
      await this.calendar.events.delete({
        calendarId: this.calendarId,
        eventId
      });
      return;
    }

    await this.calendar.events.patch({
      calendarId: this.calendarId,
      eventId,
      requestBody: {
        status: "cancelled"
      }
    });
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
      const today = new Date();
      const startDate = today.toISOString().slice(0, 10);
      const tomorrow = new Date(today.getTime() + 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
      base.start = { date: startDate };
      base.end = { date: tomorrow };
      base.colorId = this.noDueColorId;
      return base;
    }

    const dueAt = assignment.dueAt;
    if (!dueAt) {
      throw new Error(`Assignment ${assignment.sourceId} has no due date for a dated event`);
    }

    const start = new Date(dueAt);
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
