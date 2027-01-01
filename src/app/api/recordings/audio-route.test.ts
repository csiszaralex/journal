import { rmSync } from 'node:fs';
import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from '@/db/client';
import { insertRecording } from '@/db/queries/recordings';
import { recordings } from '@/db/schema';
import { dictionaryFor } from '@/i18n/dictionary';
import { AUDIO_DIR, writeAudio } from '@/lib/recordings/store';

// The route runs for real against this file's in-memory database and the
// process's temp audio folder; only the session and the language are replaced.
let signedIn = true;
vi.mock('@/lib/auth', () => ({ auth: async () => (signedIn ? { user: { id: 'u1' } } : null) }));
vi.mock('@/i18n/request', () => ({
  getDict: async () => dictionaryFor('en'),
  getLocale: async () => 'en',
}));

const { GET } = await import('./[id]/audio/route');

/** An invented recording id. */
const ID = '0f8fad5b-d9cb-469f-a165-70867728950e';
/** 100 bytes, each its own index, so a slice shows where it came from. */
const AUDIO = Uint8Array.from({ length: 100 }, (_, i) => i);

function get(id: string, range?: string) {
  const headers: Record<string, string> = range ? { range } : {};
  return GET(new NextRequest(`http://localhost:3000/api/recordings/${id}/audio`, { headers }), {
    params: Promise.resolve({ id }),
  });
}

function addRecording(withFile = true) {
  if (withFile) writeAudio(AUDIO_DIR, ID, 'webm', AUDIO);
  insertRecording({
    id: ID,
    created_at: Date.now(),
    journal_date: '2027-01-01',
    field: 'text',
    source: 'dictation',
    // A browser-supplied type the route must not serve: it serves the ext's.
    mime: 'text/html',
    ext: 'webm',
    bytes: AUDIO.length,
  });
}

beforeEach(() => {
  signedIn = true;
  db.delete(recordings).run();
  rmSync(AUDIO_DIR, { recursive: true, force: true });
});

describe('GET /api/recordings/[id]/audio', () => {
  it('refuses without a session', async () => {
    addRecording();
    signedIn = false;
    expect((await get(ID)).status).toBe(401);
  });

  it('returns the whole file without a Range header', async () => {
    addRecording();
    const res = await get(ID);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('audio/webm');
    expect(res.headers.get('content-length')).toBe('100');
    expect(res.headers.get('accept-ranges')).toBe('bytes');
    expect(res.headers.get('cache-control')).toBe('private, no-store');
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(AUDIO);
  });

  it('returns a range as 206', async () => {
    addRecording();
    const res = await get(ID, 'bytes=0-9');
    expect(res.status).toBe(206);
    expect(res.headers.get('content-range')).toBe('bytes 0-9/100');
    expect(res.headers.get('content-length')).toBe('10');
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(AUDIO.slice(0, 10));
  });

  it('answers 416 for a range past the end', async () => {
    addRecording();
    const res = await get(ID, 'bytes=100-');
    expect(res.status).toBe(416);
    expect(res.headers.get('content-range')).toBe('bytes */100');
  });

  it('answers 404 for a row whose file is gone', async () => {
    addRecording(false);
    expect((await get(ID)).status).toBe(404);
  });

  it('answers 404 for an unknown id and for one that is not a UUID', async () => {
    expect((await get(ID)).status).toBe(404);
    expect((await get('not-a-uuid')).status).toBe(404);
    expect((await get('..%2F..%2Fjournal.db')).status).toBe(404);
  });
});
