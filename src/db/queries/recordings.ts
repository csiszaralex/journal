import { and, desc, eq, isNull, lt, sql } from 'drizzle-orm';
import { db } from '../client';
import { recordings, type NewRecording, type Recording } from '../schema';

/** Adds a recording. False, and nothing written, when the id already exists. */
export function insertRecording(row: NewRecording): boolean {
  const result = db.insert(recordings).values(row).onConflictDoNothing().run();
  return result.changes === 1;
}

export function getRecording(id: string): Recording | undefined {
  return db.select().from(recordings).where(eq(recordings.id, id)).get();
}

/**
 * Stores a transcription. `transcript` is written only while it is still null,
 * so the first successful one is kept; `retranscript` is overwritten each time.
 * `audio_ms` is written along with it unless `audioMs` is null.
 */
export function setTranscript(
  id: string,
  t: { text: string; corrected: boolean; audioMs: number | null },
  target: 'transcript' | 'retranscript',
): void {
  const duration = t.audioMs === null ? {} : { audio_ms: t.audioMs };
  if (target === 'transcript') {
    db.update(recordings)
      .set({ transcript: t.text, corrected: t.corrected, ...duration })
      .where(and(eq(recordings.id, id), isNull(recordings.transcript)))
      .run();
  } else {
    db.update(recordings)
      .set({ retranscript: t.text, retranscript_corrected: t.corrected, ...duration })
      .where(eq(recordings.id, id))
      .run();
  }
}

/** Every recording, newest first. */
export function listRecordings(): Recording[] {
  return db.select().from(recordings).orderBy(desc(recordings.created_at), desc(sql`rowid`)).all();
}

export function deleteRecording(id: string): void {
  db.delete(recordings).where(eq(recordings.id, id)).run();
}

/** The recordings created strictly before `ms`. */
export function listRecordingsBefore(ms: number): Recording[] {
  return db.select().from(recordings).where(lt(recordings.created_at, ms)).all();
}
