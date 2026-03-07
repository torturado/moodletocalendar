import { describe, expect, it, vi } from "vitest";
import { runSync } from "../../src/core/run-sync.js";
import { normalizeAssignment } from "../../src/core/normalizer.js";
import { sha256 } from "../../src/utils/hash.js";
import type {
  AssignmentSource,
  CalendarTarget,
  Clock,
  ManagedCalendarEvent,
  RunContext,
  StateRepository
} from "../../src/core/ports.js";
import type {
  AssignmentState,
  Logger,
  NormalizedAssignment,
  MoodleAssignmentRaw,
  RunSummaryRecord
} from "../../src/types.js";

class FixedClock implements Clock {
  private current: Date;

  constructor(iso: string) {
    this.current = new Date(iso);
  }

  now(): Date {
    return new Date(this.current);
  }

  async sleep(): Promise<void> {
    return Promise.resolve();
  }
}

class InMemoryStateRepository implements StateRepository {
  private readonly states = new Map<string, AssignmentState>();
  private lastRun: RunSummaryRecord | null = null;

  constructor(initialStates: AssignmentState[] = []) {
    initialStates.forEach((state) => {
      this.states.set(state.sourceId, state);
    });
  }

  getAllStates(): Promise<Map<string, AssignmentState>> {
    return Promise.resolve(new Map(this.states));
  }

  upsertState(state: AssignmentState): Promise<void> {
    this.states.set(state.sourceId, state);
    return Promise.resolve();
  }

  removeState(sourceId: string): Promise<void> {
    this.states.delete(sourceId);
    return Promise.resolve();
  }

  saveRunSummary(summary: RunSummaryRecord): Promise<void> {
    this.lastRun = summary;
    return Promise.resolve();
  }

  getLatestRunSummary(): Promise<RunSummaryRecord | null> {
    return Promise.resolve(this.lastRun);
  }

  getState(sourceId: string): AssignmentState | undefined {
    return this.states.get(sourceId);
  }
}

class FakeAssignmentSource implements AssignmentSource {
  constructor(private readonly assignments: MoodleAssignmentRaw[]) {}

  fetchAssignments(): Promise<MoodleAssignmentRaw[]> {
    return Promise.resolve(this.assignments);
  }

  verifyAccess(): Promise<void> {
    return Promise.resolve();
  }
}

class FakeCalendarTarget implements CalendarTarget {
  readonly upsertCalls: Array<{ eventId?: string; sourceId: string }> = [];
  readonly cancelledEventIds: string[] = [];
  private readonly eventsBySourceId = new Map<string, ManagedCalendarEvent>();
  private readonly eventsById = new Map<string, ManagedCalendarEvent>();

  constructor(initialEvents: ManagedCalendarEvent[] = []) {
    initialEvents.forEach((event) => {
      this.eventsBySourceId.set(event.sourceId, event);
      this.eventsById.set(event.id, event);
    });
  }

  listManagedEvents(): Promise<Map<string, ManagedCalendarEvent>> {
    return Promise.resolve(new Map(this.eventsBySourceId));
  }

  getEventById(eventId: string): Promise<ManagedCalendarEvent | null> {
    return Promise.resolve(this.eventsById.get(eventId) ?? null);
  }

  upsertEvent(assignment: NormalizedAssignment, eventId?: string): Promise<ManagedCalendarEvent> {
    this.upsertCalls.push({ sourceId: assignment.sourceId, eventId });
    const event: ManagedCalendarEvent = {
      id: eventId ?? `generated-${assignment.sourceId}`,
      sourceId: assignment.sourceId,
      status: "confirmed"
    };
    this.eventsBySourceId.set(assignment.sourceId, event);
    this.eventsById.set(event.id, event);
    return Promise.resolve(event);
  }

  cancelEvent(eventId: string): Promise<void> {
    this.cancelledEventIds.push(eventId);
    this.eventsById.delete(eventId);
    return Promise.resolve();
  }

  verifyAccess(): Promise<void> {
    return Promise.resolve();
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

function createContext(clock: Clock): RunContext {
  return {
    runId: "run-123",
    logger: createLogger(),
    clock
  };
}

function createStoredHash(raw: MoodleAssignmentRaw): string {
  const assignment = normalizeAssignment("https://moodle.example.test", raw);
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

describe("runSync", () => {
  it("creates a calendar event and stores sync state for a new assignment", async () => {
    const stateRepository = new InMemoryStateRepository();
    const calendarTarget = new FakeCalendarTarget();
    const source = new FakeAssignmentSource([
      {
        id: 11,
        course: 7,
        courseName: "Arquitectura",
        name: "Entrega 1",
        intro: "<p>Detalles</p>",
        duedate: 1_700_000_000,
        timemodified: 1_700_000_123,
        cmid: 99,
        visible: true
      }
    ]);

    const summary = await runSync({
      baseUrl: "https://moodle.example.test",
      source,
      target: calendarTarget,
      stateRepository,
      context: createContext(new FixedClock("2026-03-07T10:00:00.000Z"))
    });

    expect(summary.created).toBe(1);
    expect(summary.updated).toBe(0);
    expect(summary.skipped).toBe(0);
    expect(summary.errors).toBe(0);
    expect(calendarTarget.upsertCalls).toEqual([{ sourceId: "moodle-assignment-11", eventId: undefined }]);

    expect(stateRepository.getState("moodle-assignment-11")).toMatchObject({
      googleEventId: "generated-moodle-assignment-11",
      failureCount: 0,
      lastError: null,
      lastErrorCode: null,
      status: "active"
    });
  });

  it("skips remote upsert when payload hash has not changed but refreshes last seen metadata", async () => {
    const unchangedRaw: MoodleAssignmentRaw = {
      id: 11,
      course: 7,
      courseName: "Arquitectura",
      name: "Entrega 1",
      intro: "<p>Detalles</p>",
      duedate: 1_700_000_000,
      timemodified: 1_700_000_123,
      cmid: 99,
      visible: true
    };
    const stateRepository = new InMemoryStateRepository([
      {
        sourceId: "moodle-assignment-11",
        googleEventId: "event-11",
        payloadHash: createStoredHash(unchangedRaw),
        status: "active",
        lastSeenAt: "2026-03-06T10:00:00.000Z",
        updatedAt: "2026-03-06T10:00:00.000Z",
        failureCount: 0,
        lastError: null,
        lastErrorCode: null,
        lastResult: "updated",
        sourceSnapshotHash: createStoredHash(unchangedRaw)
      }
    ]);
    const calendarTarget = new FakeCalendarTarget([
      {
        id: "event-11",
        sourceId: "moodle-assignment-11",
        status: "confirmed"
      }
    ]);
    const source = new FakeAssignmentSource([unchangedRaw]);

    const summary = await runSync({
      baseUrl: "https://moodle.example.test",
      source,
      target: calendarTarget,
      stateRepository,
      context: createContext(new FixedClock("2026-03-07T12:00:00.000Z"))
    });

    expect(summary.created).toBe(0);
    expect(summary.updated).toBe(0);
    expect(summary.skipped).toBe(1);
    expect(calendarTarget.upsertCalls).toHaveLength(0);
    expect(stateRepository.getState("moodle-assignment-11")?.lastSeenAt).toBe("2026-03-07T12:00:00.000Z");
    expect(stateRepository.getState("moodle-assignment-11")?.lastResult).toBe("skipped");
  });

  it("recreates the event when saved state points to a missing remote event", async () => {
    const stateRepository = new InMemoryStateRepository([
      {
        sourceId: "moodle-assignment-22",
        googleEventId: "missing-event",
        payloadHash: "stale-hash",
        status: "active",
        lastSeenAt: "2026-03-06T10:00:00.000Z",
        updatedAt: "2026-03-06T10:00:00.000Z",
        failureCount: 0,
        lastError: null,
        lastErrorCode: null,
        lastResult: "updated",
        sourceSnapshotHash: "stale-hash"
      }
    ]);
    const calendarTarget = new FakeCalendarTarget();
    const source = new FakeAssignmentSource([
      {
        id: 22,
        course: 3,
        courseName: "Sistemas",
        name: "Parcial",
        intro: "<p>Estudiar</p>",
        duedate: 1_700_100_000,
        timemodified: 1_700_100_111,
        cmid: 101,
        visible: true
      }
    ]);

    const summary = await runSync({
      baseUrl: "https://moodle.example.test",
      source,
      target: calendarTarget,
      stateRepository,
      context: createContext(new FixedClock("2026-03-07T15:00:00.000Z"))
    });

    expect(summary.updated).toBe(1);
    expect(calendarTarget.upsertCalls).toEqual([{ sourceId: "moodle-assignment-22", eventId: "missing-event" }]);
    expect(stateRepository.getState("moodle-assignment-22")).toMatchObject({
      googleEventId: "missing-event",
      failureCount: 0,
      lastError: null,
      lastErrorCode: null
    });
  });
});
