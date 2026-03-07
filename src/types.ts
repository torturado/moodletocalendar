export type CancelMode = "cancel" | "delete";
export type LogLevel = "debug" | "info" | "warn" | "error";
export type AssignmentSyncStatus = "active" | "no_due";
export type AssignmentSyncResult = "created" | "updated" | "skipped" | "cancelled" | "failed";

export interface MoodleAssignmentRaw {
  id: number;
  cmid?: number;
  course: number;
  courseName?: string;
  name: string;
  intro?: string;
  duedate?: number;
  timemodified?: number;
  visible?: number | boolean;
}

export interface NormalizedAssignment {
  sourceId: string;
  moodleAssignmentId: number;
  courseId: number;
  courseName: string;
  title: string;
  description: string;
  dueAt: string | null;
  updatedAt: string;
  url: string;
  active: boolean;
}

export interface AssignmentState {
  sourceId: string;
  googleEventId: string;
  payloadHash: string;
  status: AssignmentSyncStatus;
  lastSeenAt: string;
  updatedAt: string;
  failureCount?: number;
  lastError?: string | null;
  lastErrorCode?: string | null;
  lastResult?: AssignmentSyncResult;
  sourceSnapshotHash?: string;
}

export interface SyncSummary {
  runId?: string;
  startedAt: string;
  finishedAt: string;
  durationMs?: number;
  totalFetched: number;
  created: number;
  updated: number;
  cancelled: number;
  skipped: number;
  noDue: number;
  errors: number;
  fatal?: boolean;
  partialFailures?: boolean;
  lastErrorCode?: string | null;
}

export type RunSummaryRecord = SyncSummary;

export interface Logger {
  child(bindings: Record<string, unknown>): Logger;
  info(message: string, meta?: Record<string, unknown>): void;
  warn(message: string, meta?: Record<string, unknown>): void;
  error(message: string, meta?: Record<string, unknown>): void;
}
