import Database from 'better-sqlite3';
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { migrationLockPath, withMigrationLock } from './migration-lock';

let dir: string | undefined;
function tempDb(): string {
  dir = mkdtempSync(join(tmpdir(), 'journal-migrate-'));
  return join(dir, 'journal.db');
}
afterEach(() => {
  if (dir) rmSync(dir, { recursive: true, force: true });
  dir = undefined;
});

/** Whether another connection could take the lock right now, without waiting. */
function lockIsFree(dbPath: string): boolean {
  const other = new Database(migrationLockPath(dbPath), { timeout: 0 });
  try {
    other.exec('BEGIN IMMEDIATE');
    other.exec('COMMIT');
    return true;
  } catch {
    return false;
  } finally {
    other.close();
  }
}

function runChild(dbPath: string): Promise<{ code: number | null; stderr: string }> {
  const child = spawn(process.execPath, [
    join(import.meta.dirname, 'migration-lock.child.mjs'),
    join(import.meta.dirname, 'migration-lock.ts'),
    dbPath,
    join(process.cwd(), 'drizzle'),
  ]);
  let stderr = '';
  child.stderr.on('data', (chunk) => (stderr += chunk));
  return new Promise((done) => child.on('close', (code) => done({ code, stderr })));
}

describe('withMigrationLock', () => {
  it('holds the lock while migrating and releases it after', () => {
    const dbPath = tempDb();
    let heldDuring: boolean | undefined;
    withMigrationLock(dbPath, () => {
      heldDuring = !lockIsFree(dbPath);
    });
    expect(heldDuring).toBe(true);
    expect(lockIsFree(dbPath)).toBe(true);
  });

  it('releases the lock when the migration throws', () => {
    const dbPath = tempDb();
    expect(() =>
      withMigrationLock(dbPath, () => {
        throw new Error('broken migration');
      }),
    ).toThrow('broken migration');
    expect(lockIsFree(dbPath)).toBe(true);
  });

  it('runs an in-memory migration without a lock file', () => {
    let ran = false;
    withMigrationLock(':memory:', () => {
      ran = true;
    });
    expect(ran).toBe(true);
  });

  it('two processes migrating one fresh database both succeed, each migration applied once', async () => {
    const dbPath = tempDb();
    const results = await Promise.all([runChild(dbPath), runChild(dbPath)]);
    expect(results).toEqual([
      { code: 0, stderr: '' },
      { code: 0, stderr: '' },
    ]);
    const db = new Database(dbPath, { readonly: true });
    const rows = db.prepare('SELECT hash FROM __drizzle_migrations').all() as { hash: string }[];
    db.close();
    expect(new Set(rows.map((r) => r.hash)).size).toBe(rows.length);
    const journal = JSON.parse(readFileSync(join(process.cwd(), 'drizzle', 'meta', '_journal.json'), 'utf8'));
    expect(rows.length).toBe(journal.entries.length);
  }, 30_000);
});
