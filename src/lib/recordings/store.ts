// The audio files of the `recordings` table: one file per row, named
// <id>.<ext>, in AUDIO_DIR next to the database. Server only.

import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { DB_PATH } from '@/db/path';
import { deleteRecording, listRecordings, listRecordingsBefore } from '@/db/queries/recordings';
import { RECORDING_EXTENSIONS, RECORDING_RETENTION_DAYS } from './config';

/** The audio folder: `audio` beside the database file. An in-memory database
 *  (the tests) gets a temp folder per process instead, so no test writes audio
 *  into the working tree. */
export const AUDIO_DIR =
  DB_PATH === ':memory:' ? mkdtempSync(join(tmpdir(), 'journal-audio-')) : join(dirname(DB_PATH), 'audio');

const DAY_MS = 86_400_000;

/** A file with no row is left alone this long after it was last written: the
 *  upload that wrote it may not have inserted its row yet. */
const ORPHAN_GRACE_MS = 60 * 60 * 1000;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Whether `id` has the form of a recording id (a UUID), the check audioPath makes. */
export function isRecordingId(id: string): boolean {
  return UUID.test(id);
}

function isRecordingExt(ext: string): boolean {
  return (RECORDING_EXTENSIONS as readonly string[]).includes(ext);
}

/** The file of a recording. Throws unless `id` is a UUID and `ext` one of
 *  RECORDING_EXTENSIONS, so nothing else ever reaches the path. */
export function audioPath(dir: string, id: string, ext: string): string {
  if (!UUID.test(id)) throw new Error('A recording id must be a UUID');
  if (!isRecordingExt(ext)) throw new Error('Unknown recording extension');
  return join(dir, `${id}.${ext}`);
}

/** Writes a recording's audio, creating `dir` if needed. */
export function writeAudio(dir: string, id: string, ext: string, data: Uint8Array): void {
  const path = audioPath(dir, id, ext);
  mkdirSync(dir, { recursive: true });
  writeFileSync(path, data);
}

export function audioExists(dir: string, id: string, ext: string): boolean {
  return existsSync(audioPath(dir, id, ext));
}

/** Deletes a recording's audio; a missing file is not an error. */
export function removeAudio(dir: string, id: string, ext: string): void {
  rmSync(audioPath(dir, id, ext), { force: true });
}

/** The file operations purgeRecordings uses; the tests replace them to make
 *  one fail. */
export interface PurgeIo {
  /** Deletes a file; a missing file is not an error. */
  remove(path: string): void;
  /** A file's last write time in ms; throws ENOENT when the file is gone. */
  mtimeMs(path: string): number;
}

const fsIo: PurgeIo = {
  remove: (path) => rmSync(path, { force: true }),
  mtimeMs: (path) => statSync(path).mtimeMs,
};

function isEnoent(err: unknown): boolean {
  return err instanceof Error && (err as NodeJS.ErrnoException).code === 'ENOENT';
}

/**
 * Deletes the recordings older than RECORDING_RETENTION_DAYS with their files,
 * then the files in `dir` that no row names (older than ORPHAN_GRACE_MS). Only
 * files named like a recording (<UUID>.<known ext>) are touched. `rows` counts
 * deleted rows, `files` deleted files (an old row whose file was already gone
 * counts in `rows` only). A row or file that cannot be deleted is counted in
 * `failed` and skipped, so one error does not stop the rest; a row whose file
 * could not be removed is kept, so the next run tries it again. A file that
 * disappears before it is looked at is skipped without counting.
 */
export function purgeRecordings(
  now: Date,
  dir: string = AUDIO_DIR,
  io: PurgeIo = fsIo,
): { rows: number; files: number; failed: number } {
  const cutoff = now.getTime() - RECORDING_RETENTION_DAYS * DAY_MS;
  let rows = 0;
  let files = 0;
  let failed = 0;
  for (const rec of listRecordingsBefore(cutoff)) {
    try {
      if (audioExists(dir, rec.id, rec.ext)) {
        io.remove(audioPath(dir, rec.id, rec.ext));
        files++;
      }
      deleteRecording(rec.id);
      rows++;
    } catch {
      failed++;
    }
  }

  if (!existsSync(dir)) return { rows, files, failed };
  const kept = new Set(listRecordings().map((r) => `${r.id}.${r.ext}`));
  for (const name of readdirSync(dir)) {
    if (kept.has(name)) continue;
    const dot = name.lastIndexOf('.');
    const id = name.slice(0, dot);
    const ext = name.slice(dot + 1);
    if (dot < 0 || !UUID.test(id) || !isRecordingExt(ext)) continue;
    const path = audioPath(dir, id, ext);
    try {
      if (now.getTime() - io.mtimeMs(path) < ORPHAN_GRACE_MS) continue;
      io.remove(path);
      files++;
    } catch (err) {
      if (!isEnoent(err)) failed++;
    }
  }
  return { rows, files, failed };
}
