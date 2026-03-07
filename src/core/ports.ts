import type {
  AssignmentState,
  Logger,
  MoodleAssignmentRaw,
  NormalizedAssignment,
  RunSummaryRecord
} from "../types.js";

export interface Clock {
  now(): Date;
  sleep(ms: number, signal?: AbortSignal): Promise<void>;
}

export interface RunContext {
  runId: string;
  logger: Logger;
  clock: Clock;
}

export interface AssignmentSource {
  fetchAssignments(context?: RunContext): Promise<MoodleAssignmentRaw[]>;
  verifyAccess(context?: RunContext): Promise<void>;
}

export interface ManagedCalendarEvent {
  id: string;
  sourceId: string;
  status: string;
  raw?: unknown;
}

export interface CalendarTarget {
  listManagedEvents(context?: RunContext): Promise<Map<string, ManagedCalendarEvent>>;
  getEventById(eventId: string, context?: RunContext): Promise<ManagedCalendarEvent | null>;
  upsertEvent(
    assignment: NormalizedAssignment,
    existingEventId?: string,
    context?: RunContext
  ): Promise<ManagedCalendarEvent>;
  cancelEvent(eventId: string, context?: RunContext): Promise<void>;
  verifyAccess(context?: RunContext): Promise<void>;
}

export interface StateRepository {
  getAllStates(): Promise<Map<string, AssignmentState>>;
  upsertState(state: AssignmentState): Promise<void>;
  removeState(sourceId: string): Promise<void>;
  saveRunSummary(summary: RunSummaryRecord): Promise<void>;
  getLatestRunSummary(): Promise<RunSummaryRecord | null>;
}

export interface RunLock {
  token: string;
  acquiredAt: string;
}

export interface RunLockRepository {
  acquire(runId: string, context?: RunContext): Promise<RunLock | null>;
  release(token: string, context?: RunContext): Promise<void>;
  heartbeat(token: string, context?: RunContext): Promise<void>;
}
