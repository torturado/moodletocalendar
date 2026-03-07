import Database from "better-sqlite3";
import type { AssignmentState, RunSummaryRecord } from "../types.js";
import type { StateRepository } from "../core/ports.js";
import { ensureColumn, openDatabase, setSchemaVersion } from "./sqlite-shared.js";

const SCHEMA_VERSION = 2;

type AssignmentStateRow = {
  source_id: string;
  google_event_id: string;
  payload_hash: string;
  status: "active" | "no_due";
  last_seen_at: string;
  updated_at: string;
  failure_count: number | null;
  last_error: string | null;
  last_error_code: string | null;
  last_result: AssignmentState["lastResult"] | null;
  source_snapshot_hash: string | null;
};

type RunSummaryRow = {
  run_id: string | null;
  started_at: string;
  finished_at: string;
  duration_ms: number | null;
  created_count: number;
  updated_count: number;
  cancelled_count: number;
  skipped_count: number;
  no_due_count: number;
  errors_count: number;
  total_fetched: number;
  fatal: number | null;
  partial_failures: number | null;
  last_error_code: string | null;
};

export class SqliteStateRepository implements StateRepository {
  private readonly db: InstanceType<typeof Database>;

  constructor(dbPath: string) {
    this.db = openDatabase(dbPath);
    this.ensureSchema();
  }

  getAllStates(): Promise<Map<string, AssignmentState>> {
    const rows = this.db
      .prepare(
        `
          SELECT
            source_id,
            google_event_id,
            payload_hash,
            status,
            last_seen_at,
            updated_at,
            failure_count,
            last_error,
            last_error_code,
            last_result,
            source_snapshot_hash
          FROM assignment_state
        `
      )
      .all() as AssignmentStateRow[];

    const states = new Map<string, AssignmentState>();
    rows.forEach((row) => {
      states.set(row.source_id, {
        sourceId: row.source_id,
        googleEventId: row.google_event_id,
        payloadHash: row.payload_hash,
        status: row.status,
        lastSeenAt: row.last_seen_at,
        updatedAt: row.updated_at,
        failureCount: row.failure_count ?? 0,
        lastError: row.last_error,
        lastErrorCode: row.last_error_code,
        lastResult: row.last_result ?? undefined,
        sourceSnapshotHash: row.source_snapshot_hash ?? undefined
      });
    });

    return Promise.resolve(states);
  }

  upsertState(state: AssignmentState): Promise<void> {
    this.db
      .prepare(
        `
          INSERT INTO assignment_state (
            source_id,
            google_event_id,
            payload_hash,
            status,
            last_seen_at,
            updated_at,
            failure_count,
            last_error,
            last_error_code,
            last_result,
            source_snapshot_hash
          ) VALUES (
            @sourceId,
            @googleEventId,
            @payloadHash,
            @status,
            @lastSeenAt,
            @updatedAt,
            @failureCount,
            @lastError,
            @lastErrorCode,
            @lastResult,
            @sourceSnapshotHash
          )
          ON CONFLICT(source_id) DO UPDATE SET
            google_event_id = excluded.google_event_id,
            payload_hash = excluded.payload_hash,
            status = excluded.status,
            last_seen_at = excluded.last_seen_at,
            updated_at = excluded.updated_at,
            failure_count = excluded.failure_count,
            last_error = excluded.last_error,
            last_error_code = excluded.last_error_code,
            last_result = excluded.last_result,
            source_snapshot_hash = excluded.source_snapshot_hash
        `
      )
      .run({
        ...state,
        failureCount: state.failureCount ?? 0,
        lastError: state.lastError ?? null,
        lastErrorCode: state.lastErrorCode ?? null,
        lastResult: state.lastResult ?? null,
        sourceSnapshotHash: state.sourceSnapshotHash ?? state.payloadHash
      });
    return Promise.resolve();
  }

  removeState(sourceId: string): Promise<void> {
    this.db.prepare("DELETE FROM assignment_state WHERE source_id = ?").run(sourceId);
    return Promise.resolve();
  }

  saveRunSummary(summary: RunSummaryRecord): Promise<void> {
    this.db
      .prepare(
        `
          INSERT INTO sync_runs (
            run_id,
            started_at,
            finished_at,
            duration_ms,
            created_count,
            updated_count,
            cancelled_count,
            skipped_count,
            no_due_count,
            errors_count,
            total_fetched,
            fatal,
            partial_failures,
            last_error_code
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `
      )
      .run(
        summary.runId ?? null,
        summary.startedAt,
        summary.finishedAt,
        summary.durationMs ?? null,
        summary.created,
        summary.updated,
        summary.cancelled,
        summary.skipped,
        summary.noDue,
        summary.errors,
        summary.totalFetched,
        summary.fatal ? 1 : 0,
        summary.partialFailures ? 1 : 0,
        summary.lastErrorCode ?? null
      );
    return Promise.resolve();
  }

  getLatestRunSummary(): Promise<RunSummaryRecord | null> {
    const row = this.db
      .prepare(
        `
          SELECT
            run_id,
            started_at,
            finished_at,
            duration_ms,
            created_count,
            updated_count,
            cancelled_count,
            skipped_count,
            no_due_count,
            errors_count,
            total_fetched,
            fatal,
            partial_failures,
            last_error_code
          FROM sync_runs
          ORDER BY id DESC
          LIMIT 1
        `
      )
      .get() as RunSummaryRow | undefined;

    if (!row) {
      return Promise.resolve(null);
    }

    return Promise.resolve({
      runId: row.run_id ?? undefined,
      startedAt: row.started_at,
      finishedAt: row.finished_at,
      durationMs: row.duration_ms ?? undefined,
      created: row.created_count,
      updated: row.updated_count,
      cancelled: row.cancelled_count,
      skipped: row.skipped_count,
      noDue: row.no_due_count,
      errors: row.errors_count,
      totalFetched: row.total_fetched,
      fatal: Boolean(row.fatal),
      partialFailures: Boolean(row.partial_failures),
      lastErrorCode: row.last_error_code
    });
  }

  private ensureSchema(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS assignment_state (
        source_id TEXT PRIMARY KEY,
        google_event_id TEXT NOT NULL,
        payload_hash TEXT NOT NULL,
        status TEXT NOT NULL,
        last_seen_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS sync_runs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        started_at TEXT NOT NULL,
        finished_at TEXT NOT NULL,
        created_count INTEGER NOT NULL,
        updated_count INTEGER NOT NULL,
        cancelled_count INTEGER NOT NULL,
        skipped_count INTEGER NOT NULL,
        no_due_count INTEGER NOT NULL,
        errors_count INTEGER NOT NULL,
        total_fetched INTEGER NOT NULL
      );
    `);

    ensureColumn(this.db, "assignment_state", "failure_count", "INTEGER NOT NULL DEFAULT 0");
    ensureColumn(this.db, "assignment_state", "last_error", "TEXT");
    ensureColumn(this.db, "assignment_state", "last_error_code", "TEXT");
    ensureColumn(this.db, "assignment_state", "last_result", "TEXT");
    ensureColumn(this.db, "assignment_state", "source_snapshot_hash", "TEXT");

    ensureColumn(this.db, "sync_runs", "run_id", "TEXT");
    ensureColumn(this.db, "sync_runs", "duration_ms", "INTEGER");
    ensureColumn(this.db, "sync_runs", "fatal", "INTEGER NOT NULL DEFAULT 0");
    ensureColumn(this.db, "sync_runs", "partial_failures", "INTEGER NOT NULL DEFAULT 0");
    ensureColumn(this.db, "sync_runs", "last_error_code", "TEXT");

    setSchemaVersion(this.db, SCHEMA_VERSION);
  }
}
