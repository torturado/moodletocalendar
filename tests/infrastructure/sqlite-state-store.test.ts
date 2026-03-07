import Database from "better-sqlite3";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { afterEach, describe, expect, it } from "vitest";
import { SqliteStateRepository } from "../../src/infrastructure/sqlite-state-store.js";
import { SqliteRunLockRepository } from "../../src/infrastructure/sqlite-run-lock.js";

const tempPaths: string[] = [];

afterEach(() => {
  tempPaths.forEach((path) => {
    rmSync(path, { force: true, recursive: true });
  });
  tempPaths.length = 0;
});

function createDbPath(): string {
  const dir = mkdtempSync(join(tmpdir(), "moodle-sync-"));
  tempPaths.push(dir);
  return join(dir, "state.db");
}

describe("SqliteStateRepository", () => {
  it("creates the schema, persists assignment metadata and stores the latest run summary", async () => {
    const dbPath = createDbPath();
    const repository = new SqliteStateRepository(dbPath);

    await repository.upsertState({
      sourceId: "moodle-assignment-1",
      googleEventId: "event-1",
      payloadHash: "hash-1",
      status: "active",
      lastSeenAt: "2026-03-07T08:00:00.000Z",
      updatedAt: "2026-03-07T08:00:00.000Z",
      failureCount: 2,
      lastError: "quota exceeded",
      lastErrorCode: "rate_limit",
      lastResult: "failed",
      sourceSnapshotHash: "snapshot-1"
    });
    await repository.saveRunSummary({
      runId: "run-1",
      startedAt: "2026-03-07T08:00:00.000Z",
      finishedAt: "2026-03-07T08:01:00.000Z",
      durationMs: 60_000,
      totalFetched: 10,
      created: 1,
      updated: 2,
      cancelled: 3,
      skipped: 4,
      noDue: 5,
      errors: 1,
      fatal: false,
      partialFailures: true,
      lastErrorCode: "rate_limit"
    });

    const storedState = (await repository.getAllStates()).get("moodle-assignment-1");
    const latestRun = await repository.getLatestRunSummary();

    expect(storedState).toMatchObject({
      failureCount: 2,
      lastError: "quota exceeded",
      lastErrorCode: "rate_limit",
      lastResult: "failed",
      sourceSnapshotHash: "snapshot-1"
    });
    expect(latestRun).toMatchObject({
      runId: "run-1",
      durationMs: 60_000,
      partialFailures: true,
      lastErrorCode: "rate_limit"
    });

    const db = new Database(dbPath, { readonly: true });
    const schemaVersion = db
      .prepare("SELECT value FROM metadata WHERE key = 'schema_version'")
      .get() as { value: string };
    db.close();

    expect(schemaVersion.value).toBe("2");
  });
});

describe("SqliteRunLockRepository", () => {
  it("allows only one active lock token at a time", async () => {
    const dbPath = createDbPath();
    const locks = new SqliteRunLockRepository(dbPath, { staleMinutes: 5 });

    const first = await locks.acquire("run-1");
    const second = await locks.acquire("run-2");

    expect(first).not.toBeNull();
    expect(second).toBeNull();

    await locks.release(first!.token);

    const third = await locks.acquire("run-3");
    expect(third).not.toBeNull();
  });
});
