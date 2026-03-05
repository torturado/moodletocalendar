import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import Database from "better-sqlite3";
import type { AssignmentState, SyncSummary } from "../types.js";

export class StateStore {
  private readonly db: InstanceType<typeof Database>;

  constructor(dbPath: string) {
    mkdirSync(dirname(dbPath), { recursive: true });
    this.db = new Database(dbPath);
    this.ensureSchema();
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
  }

  getAllStates(): Map<string, AssignmentState> {
    const rows = this.db
      .prepare(
        `SELECT source_id, google_event_id, payload_hash, status, last_seen_at, updated_at FROM assignment_state`
      )
      .all() as Array<{
      source_id: string;
      google_event_id: string;
      payload_hash: string;
      status: "active" | "no_due";
      last_seen_at: string;
      updated_at: string;
    }>;

    const map = new Map<string, AssignmentState>();
    for (const row of rows) {
      map.set(row.source_id, {
        sourceId: row.source_id,
        googleEventId: row.google_event_id,
        payloadHash: row.payload_hash,
        status: row.status,
        lastSeenAt: row.last_seen_at,
        updatedAt: row.updated_at
      });
    }

    return map;
  }

  upsertState(input: AssignmentState): void {
    this.db
      .prepare(
        `
        INSERT INTO assignment_state (source_id, google_event_id, payload_hash, status, last_seen_at, updated_at)
        VALUES (@sourceId, @googleEventId, @payloadHash, @status, @lastSeenAt, @updatedAt)
        ON CONFLICT(source_id) DO UPDATE SET
          google_event_id=excluded.google_event_id,
          payload_hash=excluded.payload_hash,
          status=excluded.status,
          last_seen_at=excluded.last_seen_at,
          updated_at=excluded.updated_at
      `
      )
      .run(input);
  }

  removeState(sourceId: string): void {
    this.db.prepare(`DELETE FROM assignment_state WHERE source_id = ?`).run(sourceId);
  }

  saveRunSummary(summary: SyncSummary): void {
    this.db
      .prepare(
        `
        INSERT INTO sync_runs (
          started_at,
          finished_at,
          created_count,
          updated_count,
          cancelled_count,
          skipped_count,
          no_due_count,
          errors_count,
          total_fetched
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `
      )
      .run(
        summary.startedAt,
        summary.finishedAt,
        summary.created,
        summary.updated,
        summary.cancelled,
        summary.skipped,
        summary.noDue,
        summary.errors,
        summary.totalFetched
      );
  }
}
