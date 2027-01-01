import { randomUUID } from 'node:crypto';
import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '../client';
import { recordings, type NewRecording } from '../schema';
import {
  deleteRecording,
  getRecording,
  insertRecording,
  listRecordings,
  listRecordingsBefore,
  setTranscript,
} from './recordings';

const T0 = 1_800_000_000_000;

function row(overrides: Partial<NewRecording> = {}): NewRecording {
  return {
    id: randomUUID(),
    created_at: T0,
    journal_date: '2027-01-01',
    field: 'content',
    source: 'dictation',
    mime: 'audio/webm',
    ext: 'webm',
    bytes: 1234,
    ...overrides,
  };
}

beforeEach(() => {
  db.delete(recordings).run();
});

describe('insertRecording', () => {
  it('returns false and keeps one row when the id already exists', () => {
    const r = row();
    expect(insertRecording(r)).toBe(true);
    expect(insertRecording({ ...r, bytes: 99 })).toBe(false);
    const all = listRecordings();
    expect(all).toHaveLength(1);
    expect(all[0].bytes).toBe(1234);
  });

  it('stores the defaults: no transcript, not corrected', () => {
    const r = row();
    insertRecording(r);
    const got = getRecording(r.id);
    expect(got).toMatchObject({
      audio_ms: null,
      transcript: null,
      corrected: false,
      retranscript: null,
      retranscript_corrected: null,
    });
  });
});

describe('getRecording', () => {
  it('returns undefined for an unknown id', () => {
    expect(getRecording(randomUUID())).toBeUndefined();
  });
});

describe('setTranscript', () => {
  it('keeps the first transcript', () => {
    const r = row();
    insertRecording(r);
    setTranscript(r.id, { text: 'first', corrected: true, audioMs: 5000 }, 'transcript');
    setTranscript(r.id, { text: 'second', corrected: false, audioMs: 6000 }, 'transcript');
    expect(getRecording(r.id)).toMatchObject({ transcript: 'first', corrected: true, audio_ms: 5000 });
  });

  it('keeps the latest retranscript and leaves the transcript alone', () => {
    const r = row();
    insertRecording(r);
    setTranscript(r.id, { text: 'original', corrected: false, audioMs: null }, 'transcript');
    setTranscript(r.id, { text: 'redo 1', corrected: true, audioMs: 4000 }, 'retranscript');
    setTranscript(r.id, { text: 'redo 2', corrected: false, audioMs: null }, 'retranscript');
    expect(getRecording(r.id)).toMatchObject({
      transcript: 'original',
      corrected: false,
      retranscript: 'redo 2',
      retranscript_corrected: false,
      // A null audioMs leaves the stored value alone.
      audio_ms: 4000,
    });
  });
});

describe('listRecordings', () => {
  it('lists newest first', () => {
    const a = row({ created_at: T0 });
    const b = row({ created_at: T0 + 2000 });
    const c = row({ created_at: T0 + 1000 });
    insertRecording(a);
    insertRecording(b);
    insertRecording(c);
    expect(listRecordings().map((r) => r.id)).toEqual([b.id, c.id, a.id]);
  });
});

describe('listRecordingsBefore', () => {
  it('returns only rows created strictly before the time', () => {
    const older = row({ created_at: T0 - 1 });
    const exact = row({ created_at: T0 });
    const newer = row({ created_at: T0 + 1 });
    insertRecording(older);
    insertRecording(exact);
    insertRecording(newer);
    expect(listRecordingsBefore(T0).map((r) => r.id)).toEqual([older.id]);
  });
});

describe('deleteRecording', () => {
  it('removes the row', () => {
    const r = row();
    insertRecording(r);
    deleteRecording(r.id);
    expect(getRecording(r.id)).toBeUndefined();
  });
});
