import Database from "better-sqlite3";

/** How long a process waits for another one's migration before giving up. */
export const MIGRATION_LOCK_TIMEOUT_MS = 120_000;

/** The lock file of a database file: next to it, so every process that opens
 *  the database (web and worker share the same volume) sees the same lock. */
export function migrationLockPath(dbPath: string): string {
  return `${dbPath}.migrate-lock`;
}

/**
 * Runs `migrate` while holding an exclusive cross-process lock, so that two
 * processes starting together never apply the same migration twice.
 *
 * Drizzle's migrator reads the last applied migration before it opens its
 * transaction: two processes could both read the old state and the slower one
 * would re-run a migration and die on `table ... already exists`. Under this
 * lock the second one waits, then reads the finished state and does nothing.
 *
 * The lock is a write transaction on a separate file, not on the database
 * itself: the migrator's own writes on the database would wait for it forever.
 * An in-memory database belongs to one connection and needs no lock.
 */
export function withMigrationLock(dbPath: string, migrate: () => void): void {
  if (dbPath === ":memory:") {
    migrate();
    return;
  }
  const lock = new Database(migrationLockPath(dbPath), { timeout: MIGRATION_LOCK_TIMEOUT_MS });
  try {
    lock.exec("BEGIN IMMEDIATE");
    try {
      migrate();
    } finally {
      lock.exec("COMMIT");
    }
  } finally {
    lock.close();
  }
}
