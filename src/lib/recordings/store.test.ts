import { randomUUID } from 'node:crypto';
import { existsSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { db } from '@/db/client';
import { getRecording, insertRecording } from '@/db/queries/recordings';
import { recordings } from '@/db/schema';
import { RECORDING_RETENTION_DAYS } from './config';
import { AUDIO_DIR, audioExists, audioPath, purgeRecordings, removeAudio, writeAudio } from './store';

const DAY_MS = 86_400_000;
const NOW = new Date('2027-01-01T12:00:00Z');

let dir: string;

beforeEach(() => {
  db.delete(recordings).run();
  dir = mkdtempSync(join(tmpdir(), 'journal-audio-'));
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

function addRow(ageDays: number, withFile: boolean): string {
  const id = randomUUID();
  insertRecording({
    id,
    created_at: NOW.getTime() - ageDays * DAY_MS,
    journal_date: '2027-01-01',
    field: 'content',
    source: 'dictation',
    mime: 'audio/webm',
    ext: 'webm',
    bytes: 3,
  });
  if (withFile) writeAudio(dir, id, 'webm', new Uint8Array([1, 2, 3]));
  return id;
}

describe('AUDIO_DIR', () => {
  it('is a temp dir outside the repo when the database is in memory', () => {
    expect(AUDIO_DIR.startsWith(tmpdir())).toBe(true);
    expect(AUDIO_DIR.startsWith(process.cwd())).toBe(false);
  });
});

describe('audioPath', () => {
  it('joins the id and extension inside the dir', () => {
    const id = randomUUID();
    expect(audioPath(dir, id, 'webm')).toBe(join(dir, `${id}.webm`));
  });

  it('refuses an id that is not a UUID or an unknown extension', () => {
    expect(() => audioPath(dir, '../etc/passwd', 'webm')).toThrow();
    expect(() => audioPath(dir, randomUUID(), 'exe')).toThrow();
    expect(() => audioPath(dir, randomUUID(), 'webm/../x')).toThrow();
  });
});

describe('writeAudio / audioExists / removeAudio', () => {
  it('writes into a dir it creates, and a missing file is not an error to remove', () => {
    const nested = join(dir, 'a', 'b');
    const id = randomUUID();
    writeAudio(nested, id, 'ogg', new Uint8Array([9]));
    expect(audioExists(nested, id, 'ogg')).toBe(true);
    removeAudio(nested, id, 'ogg');
    expect(audioExists(nested, id, 'ogg')).toBe(false);
    expect(() => removeAudio(nested, id, 'ogg')).not.toThrow();
  });
});

describe('purgeRecordings', () => {
  it(`drops rows older than ${RECORDING_RETENTION_DAYS} days, their files and orphan files`, () => {
    const old = addRow(31, true);
    const young = addRow(29, true);
    const youngNoFile = addRow(1, false);
    const orphan = randomUUID();
    const orphanPath = audioPath(dir, orphan, 'mp4');
    writeFileSync(orphanPath, new Uint8Array([7]));
    // Old enough to be past the grace a fresh upload gets before its row lands.
    const past = (NOW.getTime() - DAY_MS) / 1000;
    utimesSync(orphanPath, past, past);

    expect(purgeRecordings(NOW, dir)).toEqual({ rows: 1, files: 2, failed: 0 });

    expect(getRecording(old)).toBeUndefined();
    expect(audioExists(dir, old, 'webm')).toBe(false);
    expect(existsSync(orphanPath)).toBe(false);
    expect(getRecording(young)).toBeDefined();
    expect(audioExists(dir, young, 'webm')).toBe(true);
    expect(getRecording(youngNoFile)).toBeDefined();
  });

  it('deletes an old row whose file is missing, counting it in rows only', () => {
    const old = addRow(31, false);
    expect(purgeRecordings(NOW, dir)).toEqual({ rows: 1, files: 0, failed: 0 });
    expect(getRecording(old)).toBeUndefined();
  });

  it('keeps a fresh file that has no row yet, and files it does not recognise', () => {
    const fresh = randomUUID();
    writeAudio(dir, fresh, 'webm', new Uint8Array([1]));
    const stranger = join(dir, 'notes.txt');
    writeFileSync(stranger, 'x');
    const past = (NOW.getTime() - DAY_MS) / 1000;
    utimesSync(stranger, past, past);
    // `now` a minute after the file's real mtime.
    expect(purgeRecordings(new Date(Date.now() + 60_000), dir)).toEqual({ rows: 0, files: 0, failed: 0 });
    expect(audioExists(dir, fresh, 'webm')).toBe(true);
    expect(existsSync(stranger)).toBe(true);
  });

  it('is a no-op when the dir does not exist', () => {
    expect(purgeRecordings(NOW, join(dir, 'missing'))).toEqual({ rows: 0, files: 0, failed: 0 });
  });

  it('skips a file it cannot remove and one that vanishes, and purges the rest', () => {
    const stuck = addRow(31, true);
    const old = addRow(31, true);
    const past = (NOW.getTime() - DAY_MS) / 1000;
    const orphanPaths = [randomUUID(), randomUUID()].map((id) => audioPath(dir, id, 'mp4'));
    for (const path of orphanPaths) {
      writeFileSync(path, new Uint8Array([7]));
      utimesSync(path, past, past);
    }
    const [vanished, orphan] = orphanPaths;
    const stuckPath = audioPath(dir, stuck, 'webm');

    const result = purgeRecordings(NOW, dir, {
      remove: (path) => {
        if (path === stuckPath) throw Object.assign(new Error('busy'), { code: 'EBUSY' });
        rmSync(path, { force: true });
      },
      mtimeMs: (path) => {
        // Gone between readdir and stat.
        if (path === vanished) throw Object.assign(new Error('gone'), { code: 'ENOENT' });
        return past * 1000;
      },
    });

    expect(result).toEqual({ rows: 1, files: 2, failed: 1 });
    // The stuck row stays with its file, so the next run tries it again.
    expect(getRecording(stuck)).toBeDefined();
    expect(audioExists(dir, stuck, 'webm')).toBe(true);
    expect(getRecording(old)).toBeUndefined();
    expect(audioExists(dir, old, 'webm')).toBe(false);
    expect(existsSync(orphan)).toBe(false);
  });
});
