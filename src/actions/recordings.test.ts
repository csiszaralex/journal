import { rmSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from '@/db/client';
import { listAuditLogs } from '@/db/queries/audit';
import { getRecording, insertRecording } from '@/db/queries/recordings';
import { setBooleanSetting } from '@/db/queries/settings';
import { recordings } from '@/db/schema';
import { dictionaryFor } from '@/i18n/dictionary';
import { DICTATION_CORRECTION } from '@/lib/dictation/config';
import { AUDIO_DIR, audioExists, writeAudio } from '@/lib/recordings/store';

// The actions run for real against this file's in-memory database, audit log
// and the process's temp audio folder; the session, the language, the cache
// and Scribe are replaced.
const transcribe = vi.fn();
vi.mock('@/lib/auth', () => ({ requireUserId: async () => 'u1' }));
vi.mock('@/i18n/request', () => ({ getDict: async () => dictionaryFor('en') }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@/lib/dictation/scribe', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/dictation/scribe')>()),
  transcribe: (...args: unknown[]) => transcribe(...args),
}));

const { deleteRecordingAction, retranscribeRecordingAction } = await import('./recordings');

/** An invented recording id. */
const ID = '0f8fad5b-d9cb-469f-a165-70867728950e';

function addRecording(withFile = true) {
  if (withFile) writeAudio(AUDIO_DIR, ID, 'webm', new Uint8Array([1, 2, 3]));
  insertRecording({
    id: ID,
    created_at: Date.now(),
    journal_date: '2027-01-01',
    field: 'text',
    source: 'dictation',
    mime: 'audio/webm',
    ext: 'webm',
    bytes: 3,
  });
}

function lastAudit() {
  const row = listAuditLogs({ page: 1, limit: 1 }).items[0];
  return { event: row?.event, metadata: JSON.parse(row?.metadata ?? '{}') };
}

beforeEach(() => {
  transcribe.mockReset();
  db.delete(recordings).run();
  rmSync(AUDIO_DIR, { recursive: true, force: true });
  setBooleanSetting(DICTATION_CORRECTION, false);
});

describe('retranscribeRecordingAction', () => {
  it('reports a missing file without calling Scribe', async () => {
    addRecording(false);
    const res = await retranscribeRecordingAction({ id: ID });
    expect(res.data).toEqual({ ok: false, reason: 'missing' });
    expect(transcribe).not.toHaveBeenCalled();
    expect(lastAudit()).toEqual({ event: 'recordings.retranscribe', metadata: { id: ID, ok: false, reason: 'missing' } });
  });

  it('writes the new text to retranscript and keeps transcript', async () => {
    addRecording();
    transcribe.mockResolvedValueOnce({ ok: true, text: 'first', audioMs: 1000 });
    await retranscribeRecordingAction({ id: ID });
    // The first run fills retranscript only: transcript is written by POST /api/transcribe.
    transcribe.mockResolvedValueOnce({ ok: true, text: 'again', audioMs: 1000 });
    const res = await retranscribeRecordingAction({ id: ID });
    expect(res.data).toEqual({ ok: true, text: 'again', corrected: false });
    expect(getRecording(ID)).toMatchObject({ transcript: null, retranscript: 'again', audio_ms: 1000 });
    expect(lastAudit()).toEqual({ event: 'recordings.retranscribe', metadata: { id: ID, ok: true } });
  });

  it('refuses an id that is not a UUID', async () => {
    const res = await retranscribeRecordingAction({ id: '../journal' });
    expect(res.validationErrors).toBeDefined();
  });
});

describe('deleteRecordingAction', () => {
  it('removes the file and the row, and audits it', async () => {
    addRecording();
    const res = await deleteRecordingAction({ id: ID });
    expect(res.data).toEqual({ ok: true });
    expect(getRecording(ID)).toBeUndefined();
    expect(audioExists(AUDIO_DIR, ID, 'webm')).toBe(false);
    expect(lastAudit()).toEqual({ event: 'recordings.delete', metadata: { id: ID } });
  });

  it('succeeds for an unknown id', async () => {
    const res = await deleteRecordingAction({ id: ID });
    expect(res.data).toEqual({ ok: true });
    expect(res.serverError).toBeUndefined();
  });
});
