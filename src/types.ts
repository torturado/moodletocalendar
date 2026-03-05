export type CancelMode = "cancel" | "delete";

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
  status: "active" | "no_due";
  lastSeenAt: string;
  updatedAt: string;
}

export interface SyncSummary {
  startedAt: string;
  finishedAt: string;
  totalFetched: number;
  created: number;
  updated: number;
  cancelled: number;
  skipped: number;
  noDue: number;
  errors: number;
}

export interface Logger {
  info(message: string, meta?: Record<string, unknown>): void;
  warn(message: string, meta?: Record<string, unknown>): void;
  error(message: string, meta?: Record<string, unknown>): void;
}