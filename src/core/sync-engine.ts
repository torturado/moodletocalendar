import { normalizeAssignments } from "./normalizer.js";
import { sha256 } from "../utils/hash.js";
import type { Logger, NormalizedAssignment, SyncSummary } from "../types.js";
import { MoodleClient } from "../clients/moodle-client.js";
import { GoogleCalendarClient } from "../clients/google-calendar-client.js";
import { StateStore } from "../store/state-store.js";

interface SyncEngineOptions {
  baseUrl: string;
  moodleClient: MoodleClient;
  googleClient: GoogleCalendarClient;
  stateStore: StateStore;
  logger: Logger;
}

function assignmentHash(assignment: NormalizedAssignment): string {
  return sha256(
    JSON.stringify({
      sourceId: assignment.sourceId,
      title: assignment.title,
      description: assignment.description,
      courseName: assignment.courseName,
      dueAt: assignment.dueAt,
      active: assignment.active,
      url: assignment.url,
      updatedAt: assignment.updatedAt
    })
  );
}

export class SyncEngine {
  private readonly baseUrl: string;
  private readonly moodleClient: MoodleClient;
  private readonly googleClient: GoogleCalendarClient;
  private readonly stateStore: StateStore;
  private readonly logger: Logger;

  constructor(opts: SyncEngineOptions) {
    this.baseUrl = opts.baseUrl;
    this.moodleClient = opts.moodleClient;
    this.googleClient = opts.googleClient;
    this.stateStore = opts.stateStore;
    this.logger = opts.logger;
  }

  async runSync(): Promise<SyncSummary> {
    const startedAt = new Date().toISOString();
    const summary: SyncSummary = {
      startedAt,
      finishedAt: startedAt,
      totalFetched: 0,
      created: 0,
      updated: 0,
      cancelled: 0,
      skipped: 0,
      noDue: 0,
      errors: 0
    };

    this.logger.info("sync.start", { startedAt });

    try {
      const rows = await this.moodleClient.fetchAssignments();
      const normalized = normalizeAssignments(this.baseUrl, rows);
      summary.totalFetched = normalized.length;

      const calendarEvents = await this.googleClient.listManagedEvents();
      const stateMap = this.stateStore.getAllStates();
      const activeIncomingIds = new Set<string>();

      for (const assignment of normalized) {
        if (!assignment.active) {
          continue;
        }

        activeIncomingIds.add(assignment.sourceId);
        if (!assignment.dueAt) {
          summary.noDue += 1;
        }

        const hash = assignmentHash(assignment);
        const existingState = stateMap.get(assignment.sourceId);
        let existingEvent = calendarEvents.get(assignment.sourceId);

        if (!existingEvent && existingState?.googleEventId) {
          existingEvent = (await this.googleClient.getEventById(existingState.googleEventId)) ?? undefined;
        }

        const noChanges = Boolean(existingEvent) && existingState?.payloadHash === hash;

        if (noChanges && existingState) {
          summary.skipped += 1;
          this.stateStore.upsertState({
            sourceId: assignment.sourceId,
            googleEventId: existingState.googleEventId,
            payloadHash: hash,
            status: assignment.dueAt ? "active" : "no_due",
            lastSeenAt: new Date().toISOString(),
            updatedAt: existingState.updatedAt
          });
          continue;
        }

        try {
          const upserted = await this.googleClient.upsertEvent(
            assignment,
            existingEvent?.id ?? existingState?.googleEventId
          );
          if (!upserted.id) {
            throw new Error(`Google event ID missing for ${assignment.sourceId}`);
          }

          const isCreate = !existingEvent && !existingState;
          if (isCreate) {
            summary.created += 1;
          } else {
            summary.updated += 1;
          }

          this.stateStore.upsertState({
            sourceId: assignment.sourceId,
            googleEventId: upserted.id,
            payloadHash: hash,
            status: assignment.dueAt ? "active" : "no_due",
            lastSeenAt: new Date().toISOString(),
            updatedAt: new Date().toISOString()
          });
        } catch (error) {
          summary.errors += 1;
          this.logger.error("sync.assignment_failed", {
            sourceId: assignment.sourceId,
            error: error instanceof Error ? error.message : String(error)
          });
        }
      }

      const knownIds = new Set<string>([...stateMap.keys(), ...calendarEvents.keys()]);
      for (const knownId of knownIds) {
        if (activeIncomingIds.has(knownId)) {
          continue;
        }

        const knownEvent = calendarEvents.get(knownId);
        const knownState = stateMap.get(knownId);
        const eventId = knownEvent?.id ?? knownState?.googleEventId;

        if (!eventId) {
          this.stateStore.removeState(knownId);
          continue;
        }

        try {
          await this.googleClient.cancelEvent(eventId);
          this.stateStore.removeState(knownId);
          summary.cancelled += 1;
        } catch (error) {
          summary.errors += 1;
          this.logger.error("sync.cancellation_failed", {
            sourceId: knownId,
            eventId,
            error: error instanceof Error ? error.message : String(error)
          });
        }
      }
    } catch (error) {
      summary.errors += 1;
      this.logger.error("sync.failed", {
        error: error instanceof Error ? error.message : String(error)
      });
    }

    summary.finishedAt = new Date().toISOString();
    this.stateStore.saveRunSummary(summary);
    this.logger.info("sync.finish", { ...summary });
    return summary;
  }
}