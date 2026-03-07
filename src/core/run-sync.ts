import { normalizeAssignments } from "./normalizer.js";
import { computeAssignmentHash } from "./reconcile-assignments.js";
import type { AssignmentState, NormalizedAssignment, RunSummaryRecord } from "../types.js";
import type { RunContext, AssignmentSource, CalendarTarget, StateRepository } from "./ports.js";

interface RunSyncOptions {
  baseUrl: string;
  source: AssignmentSource;
  target: CalendarTarget;
  stateRepository: StateRepository;
  context: RunContext;
}

function extractErrorCode(error: unknown): string | null {
  if (typeof error === "object" && error !== null) {
    const code = "code" in error ? error.code : null;
    if (typeof code === "string") {
      return code;
    }
  }

  return null;
}

function buildState(input: {
  assignment: NormalizedAssignment;
  existingState?: AssignmentState;
  googleEventId: string;
  payloadHash: string;
  nowIso: string;
  lastResult: AssignmentState["lastResult"];
  lastError: string | null;
  lastErrorCode: string | null;
  failureCount: number;
}): AssignmentState {
  const { assignment, existingState, googleEventId, payloadHash, nowIso } = input;

  return {
    ...existingState,
    sourceId: assignment.sourceId,
    googleEventId,
    payloadHash,
    status: assignment.dueAt ? "active" : "no_due",
    lastSeenAt: nowIso,
    updatedAt: nowIso,
    failureCount: input.failureCount,
    lastError: input.lastError,
    lastErrorCode: input.lastErrorCode,
    lastResult: input.lastResult,
    sourceSnapshotHash: payloadHash
  };
}

export async function runSync(options: RunSyncOptions): Promise<RunSummaryRecord> {
  const startedAt = options.context.clock.now();
  const logger = options.context.logger.child({ runId: options.context.runId });
  const summary: RunSummaryRecord = {
    runId: options.context.runId,
    startedAt: startedAt.toISOString(),
    finishedAt: startedAt.toISOString(),
    durationMs: 0,
    totalFetched: 0,
    created: 0,
    updated: 0,
    cancelled: 0,
    skipped: 0,
    noDue: 0,
    errors: 0,
    fatal: false,
    partialFailures: false,
    lastErrorCode: null
  };

  logger.info("sync.start", { startedAt: summary.startedAt });

  try {
    const rows = await options.source.fetchAssignments(options.context);
    const normalized = normalizeAssignments(options.baseUrl, rows);
    summary.totalFetched = normalized.length;

    const calendarEvents = await options.target.listManagedEvents(options.context);
    const stateMap = await options.stateRepository.getAllStates();
    const activeIncomingIds = new Set<string>();

    for (const assignment of normalized) {
      if (!assignment.active) {
        continue;
      }

      activeIncomingIds.add(assignment.sourceId);
      if (!assignment.dueAt) {
        summary.noDue += 1;
      }

      const payloadHash = computeAssignmentHash(assignment);
      const existingState = stateMap.get(assignment.sourceId);
      let existingEvent = calendarEvents.get(assignment.sourceId);

      if (!existingEvent && existingState?.googleEventId) {
        existingEvent = (await options.target.getEventById(existingState.googleEventId, options.context)) ?? undefined;
      }

      const noChanges = Boolean(existingEvent) && existingState?.payloadHash === payloadHash;
      const nowIso = options.context.clock.now().toISOString();

      if (noChanges) {
        summary.skipped += 1;
        await options.stateRepository.upsertState(
          buildState({
            assignment,
            existingState,
            googleEventId: existingState?.googleEventId ?? existingEvent?.id ?? "",
            payloadHash,
            nowIso,
            lastResult: "skipped",
            lastError: null,
            lastErrorCode: null,
            failureCount: 0
          })
        );
        continue;
      }

      try {
        const upserted = await options.target.upsertEvent(
          assignment,
          existingEvent?.id ?? existingState?.googleEventId,
          options.context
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

        await options.stateRepository.upsertState(
          buildState({
            assignment,
            existingState,
            googleEventId: upserted.id,
            payloadHash,
            nowIso,
            lastResult: isCreate ? "created" : "updated",
            lastError: null,
            lastErrorCode: null,
            failureCount: 0
          })
        );
      } catch (error) {
        const errorCode = extractErrorCode(error);
        summary.errors += 1;
        summary.partialFailures = true;
        summary.lastErrorCode = errorCode;

        await options.stateRepository.upsertState(
          buildState({
            assignment,
            existingState,
            googleEventId: existingState?.googleEventId ?? "",
            payloadHash: existingState?.payloadHash ?? payloadHash,
            nowIso,
            lastResult: "failed",
            lastError: error instanceof Error ? error.message : String(error),
            lastErrorCode: errorCode,
            failureCount: (existingState?.failureCount ?? 0) + 1
          })
        );

        logger.error("sync.assignment_failed", {
          sourceId: assignment.sourceId,
          error: error instanceof Error ? error.message : String(error),
          errorCode
        });
      }
    }

    const knownIds = new Set<string>([...stateMap.keys(), ...calendarEvents.keys()]);
    for (const knownId of knownIds) {
      if (activeIncomingIds.has(knownId)) {
        continue;
      }

      const existingEvent = calendarEvents.get(knownId);
      const existingState = stateMap.get(knownId);
      const eventId = existingEvent?.id ?? existingState?.googleEventId;
      if (!eventId) {
        await options.stateRepository.removeState(knownId);
        continue;
      }

      try {
        await options.target.cancelEvent(eventId, options.context);
        await options.stateRepository.removeState(knownId);
        summary.cancelled += 1;
      } catch (error) {
        const errorCode = extractErrorCode(error);
        summary.errors += 1;
        summary.partialFailures = true;
        summary.lastErrorCode = errorCode;
        logger.error("sync.cancellation_failed", {
          sourceId: knownId,
          eventId,
          error: error instanceof Error ? error.message : String(error),
          errorCode
        });
      }
    }
  } catch (error) {
    const errorCode = extractErrorCode(error);
    summary.errors += 1;
    summary.fatal = true;
    summary.partialFailures = true;
    summary.lastErrorCode = errorCode;
    logger.error("sync.failed", {
      error: error instanceof Error ? error.message : String(error),
      errorCode
    });
  } finally {
    const finishedAt = options.context.clock.now();
    summary.finishedAt = finishedAt.toISOString();
    summary.durationMs = finishedAt.getTime() - startedAt.getTime();
    await options.stateRepository.saveRunSummary(summary);
    logger.info("sync.finish", { ...summary });
  }

  return summary;
}
