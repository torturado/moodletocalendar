import { randomUUID } from "node:crypto";
import Database from "better-sqlite3";
import type { RunLock, RunLockRepository } from "../core/ports.js";
import { openDatabase } from "./sqlite-shared.js";

interface SqliteRunLockRepositoryOptions {
  staleMinutes: number;
}

type LockRow = {
  token: string;
  acquired_at: string;
  heartbeat_at: string;
};

export class SqliteRunLockRepository implements RunLockRepository {
  private readonly db: InstanceType<typeof Database>;
  private readonly staleMinutes: number;

  constructor(dbPath: string, options: SqliteRunLockRepositoryOptions) {
    this.db = openDatabase(dbPath);
    this.staleMinutes = options.staleMinutes;
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS run_lock (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        token TEXT NOT NULL,
        run_id TEXT NOT NULL,
        acquired_at TEXT NOT NULL,
        heartbeat_at TEXT NOT NULL
      );
    `);
  }

  acquire(runId: string): Promise<RunLock | null> {
    const token = randomUUID();
    const nowIso = new Date().toISOString();

    const tx = this.db.transaction(() => {
      const row = this.db.prepare("SELECT token, acquired_at, heartbeat_at FROM run_lock WHERE id = 1").get() as
        | LockRow
        | undefined;
      if (!row) {
        this.db
          .prepare(
            `
              INSERT INTO run_lock (id, token, run_id, acquired_at, heartbeat_at)
              VALUES (1, ?, ?, ?, ?)
            `
          )
          .run(token, runId, nowIso, nowIso);
        return { token, acquiredAt: nowIso };
      }

      const staleAt = Date.now() - this.staleMinutes * 60_000;
      if (new Date(row.heartbeat_at).getTime() > staleAt) {
        return null;
      }

      this.db
        .prepare(
          `
            UPDATE run_lock
            SET token = ?, run_id = ?, acquired_at = ?, heartbeat_at = ?
            WHERE id = 1
          `
        )
        .run(token, runId, nowIso, nowIso);
      return { token, acquiredAt: nowIso };
    });

    return Promise.resolve(tx());
  }

  release(token: string): Promise<void> {
    this.db.prepare("DELETE FROM run_lock WHERE id = 1 AND token = ?").run(token);
    return Promise.resolve();
  }

  heartbeat(token: string): Promise<void> {
    this.db
      .prepare("UPDATE run_lock SET heartbeat_at = ? WHERE id = 1 AND token = ?")
      .run(new Date().toISOString(), token);
    return Promise.resolve();
  }
}
