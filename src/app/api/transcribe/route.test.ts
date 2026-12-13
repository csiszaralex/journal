import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { sql } from 'drizzle-orm';
import { db } from '@/db/client';
import { listAuditLogs } from '@/db/queries/audit';
import { setBooleanSetting } from '@/db/queries/settings';
import { aiCalls } from '@/db/schema';
import { dictionaryFor } from '@/i18n/dictionary';
import { DICTATION_CORRECTION, MAX_UPLOAD_BYTES } from '@/lib/dictation/config';

// The route runs for real against this file's in-memory database; the session,
// the request language, Scribe and the Anthropic client are replaced.
const create = vi.fn();
const transcribe = vi.fn();
vi.mock('@/lib/auth', () => ({ auth: async () => ({ user: { id: 'u1' } }) }));
// The UI language is English here, so the test below proves the speech
// language does not follow it.
vi.mock('@/i18n/request', () => ({
  getDict: async () => dictionaryFor('en'),
  getLocale: async () => 'en',
}));
vi.mock('@/lib/rate-limit', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/rate-limit')>()),
  limitDictation: () => ({ ok: true }),
}));
vi.mock('@/lib/ai/anthropic', () => ({
  getAnthropicClient: () => ({ messages: { create } }),
}));
vi.mock('@/lib/dictation/scribe', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/dictation/scribe')>()),
  transcribe: (...args: unknown[]) => transcribe(...args),
}));

const route = await import('./route');
const errors = dictionaryFor('en').errors.api;

function jsonAnswer(answer: unknown) {
  return {
    content: [{ type: 'text', text: JSON.stringify(answer) }],
    stop_reason: 'end_turn',
    usage: { input_tokens: 11, output_tokens: 7 },
  };
}

function upload(fields: { file?: Blob | null; mode?: string; name?: string } = {}) {
  const form = new FormData();
  const file = fields.file === undefined ? new Blob(['audio'], { type: 'audio/webm' }) : fields.file;
  if (file) form.append('file', file, fields.name ?? 'chunk.webm');
  form.append('mode', fields.mode ?? 'final');
  return route.POST(
    new NextRequest('http://localhost:3000/api/transcribe', {
      method: 'POST',
      headers: { 'sec-fetch-site': 'same-origin' },
      body: form,
    }),
  );
}

function auditCount() {
  return listAuditLogs({ page: 1, limit: 1 }).total;
}

/** The `ai_calls` rows the request wrote, oldest first. */
function calls() {
  return db.select().from(aiCalls).orderBy(sql`rowid`).all();
}

beforeEach(() => {
  create.mockReset();
  transcribe.mockReset();
  db.delete(aiCalls).run();
  setBooleanSetting(DICTATION_CORRECTION, true);
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('POST /api/transcribe', () => {
  it('final, correction on: returns the corrected text, Claude gets the raw one', async () => {
    transcribe.mockResolvedValue({ ok: true, text: 'raw', audioMs: null });
    create.mockResolvedValue(jsonAnswer({ text: 'fixed' }));
    const res = await upload();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ text: 'fixed', corrected: true });
    expect(create.mock.calls[0][0].messages).toEqual([{ role: 'user', content: 'raw' }]);
    expect(transcribe).toHaveBeenCalledWith(expect.any(Blob), 'chunk.webm', 'hu');
  });

  it('final with correction: logs the transcription and the correction, and writes no audit line', async () => {
    transcribe.mockResolvedValue({ ok: true, text: 'raw', audioMs: 2000 });
    create.mockResolvedValue(jsonAnswer({ text: 'fixed' }));
    const before = auditCount();
    await upload();
    expect(calls()).toMatchObject([
      { provider: 'elevenlabs', feature: 'dictation-final', outcome: 'ok', audio_bytes: 5, audio_ms: 2000, response_text: 'raw' },
      { provider: 'anthropic', feature: 'dictation-correction', outcome: 'ok', user_text: 'raw' },
    ]);
    expect(auditCount()).toBe(before);
  });

  it('the correction gets a deadline and no retry', async () => {
    transcribe.mockResolvedValue({ ok: true, text: 'raw', audioMs: null });
    create.mockResolvedValue(jsonAnswer({ text: 'fixed' }));
    await upload();
    const options = create.mock.calls[0][1];
    expect(options.maxRetries).toBe(0);
    expect(options.signal).toBeInstanceOf(AbortSignal);
    expect(options.signal.aborted).toBe(false);
  });

  it('a correction past its deadline: falls back to the raw text', async () => {
    transcribe.mockResolvedValue({ ok: true, text: 'raw', audioMs: null });
    // What the SDK throws when the request's signal fires.
    create.mockRejectedValueOnce(Object.assign(new Error('Request was aborted.'), { name: 'APIUserAbortError' }));
    const res = await upload();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ text: 'raw', corrected: false });
  });

  it('final, correction off: returns the raw text without calling Claude', async () => {
    setBooleanSetting(DICTATION_CORRECTION, false);
    transcribe.mockResolvedValue({ ok: true, text: 'raw', audioMs: null });
    const res = await upload();
    expect(await res.json()).toEqual({ text: 'raw', corrected: false });
    expect(create).not.toHaveBeenCalled();
  });

  it('preview: returns the raw text without calling Claude even with the setting on', async () => {
    transcribe.mockResolvedValue({ ok: true, text: 'raw', audioMs: null });
    const res = await upload({ mode: 'preview' });
    expect(await res.json()).toEqual({ text: 'raw', corrected: false });
    expect(create).not.toHaveBeenCalled();
  });

  it('preview: logs a dictation-preview call, failed or not, and writes no audit line', async () => {
    transcribe.mockResolvedValue({ ok: true, text: 'raw', audioMs: 1000 });
    const before = auditCount();
    await upload({ mode: 'preview' });
    transcribe.mockResolvedValue({ ok: false, reason: 'failed', status: 500 });
    await upload({ mode: 'preview' });
    expect(calls()).toMatchObject([
      { feature: 'dictation-preview', outcome: 'ok' },
      { feature: 'dictation-preview', outcome: 'failed' },
    ]);
    expect(auditCount()).toBe(before);
  });

  it('Claude fails: falls back to the raw text with status 200', async () => {
    transcribe.mockResolvedValue({ ok: true, text: 'raw', audioMs: null });
    create.mockResolvedValueOnce({
      content: [{ type: 'text', text: 'no' }],
      stop_reason: 'end_turn',
      usage: { input_tokens: 1, output_tokens: 1 },
    });
    let res = await upload();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ text: 'raw', corrected: false });

    create.mockRejectedValueOnce(new Error('network'));
    res = await upload();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ text: 'raw', corrected: false });
    // The correction's own row records that it failed.
    expect(calls().filter((c) => c.feature === 'dictation-correction').map((c) => c.outcome)).toEqual([
      'validation_failed',
      'Error',
    ]);
  });

  it('empty speech: returns an empty text without calling Claude', async () => {
    transcribe.mockResolvedValue({ ok: true, text: '', audioMs: null });
    const res = await upload();
    expect(await res.json()).toEqual({ text: '', corrected: false });
    expect(create).not.toHaveBeenCalled();
  });

  it('too large: answers 413 without calling Scribe', async () => {
    const res = await upload({ file: new Blob([new Uint8Array(MAX_UPLOAD_BYTES + 1)]) });
    expect(res.status).toBe(413);
    expect(await res.json()).toEqual({ error: errors.dictationTooLarge });
    expect(transcribe).not.toHaveBeenCalled();
  });

  it('too large: refused by Content-Length and by file size, with nothing logged', async () => {
    const before = auditCount();
    const bySize = await upload({ file: new Blob([new Uint8Array(MAX_UPLOAD_BYTES + 1)]), mode: 'preview' });
    expect(bySize.status).toBe(413);

    const declared = MAX_UPLOAD_BYTES + 64 * 1024 + 1;
    const res = await route.POST(
      new NextRequest('http://localhost:3000/api/transcribe', {
        method: 'POST',
        headers: {
          'content-type': 'multipart/form-data; boundary=x',
          'content-length': String(declared),
          'sec-fetch-site': 'same-origin',
        },
        body: 'x',
      }),
    );
    expect(res.status).toBe(413);
    expect(await res.json()).toEqual({ error: errors.dictationTooLarge });
    expect(transcribe).not.toHaveBeenCalled();
    // No call was made, so there is nothing to log.
    expect(calls()).toEqual([]);
    expect(auditCount()).toBe(before);
  });

  it('refuses a cross-site upload with 403 before Scribe', async () => {
    const form = new FormData();
    form.append('file', new Blob(['audio']), 'chunk.webm');
    form.append('mode', 'final');
    const res = await route.POST(
      new NextRequest('http://localhost:3000/api/transcribe', {
        method: 'POST',
        headers: { 'sec-fetch-site': 'cross-site' },
        body: form,
      }),
    );
    expect(res.status).toBe(403);
    expect(transcribe).not.toHaveBeenCalled();
  });

  it('never logs the transcript when Claude answers badly', async () => {
    transcribe.mockResolvedValue({ ok: true, text: 'raw', audioMs: null });
    create.mockResolvedValueOnce({
      content: [{ type: 'text', text: 'MARKER-journal-text' }],
      stop_reason: 'end_turn',
      usage: { input_tokens: 1, output_tokens: 1 },
    });
    create.mockRejectedValueOnce(new Error('network'));
    await upload();
    await upload();
    const logged = JSON.stringify(vi.mocked(console.error).mock.calls);
    expect(logged).not.toContain('MARKER');
    expect(logged).not.toContain('raw');
  });

  it('bad requests: no file, an unknown mode and a JSON body are each 400', async () => {
    for (const res of [
      await upload({ file: null }),
      await upload({ mode: 'other' }),
      await route.POST(
        new NextRequest('http://localhost:3000/api/transcribe', {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'sec-fetch-site': 'same-origin' },
          body: '{}',
        }),
      ),
    ]) {
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: errors.invalidRequestBody });
    }
    expect(transcribe).not.toHaveBeenCalled();
  });

  it.each([
    ['not-configured', 503, errors.dictationNotConfigured],
    ['quota', 503, errors.dictationQuota],
    ['failed', 502, errors.dictationFailed],
  ])('Scribe %s: answers %i with its message', async (reason, status, message) => {
    transcribe.mockResolvedValue({ ok: false, reason, status: 500 });
    const before = auditCount();
    const res = await upload();
    expect(res.status).toBe(status);
    expect(await res.json()).toEqual({ error: message });
    expect(auditCount()).toBe(before);
    // Not configured: no request went out, so there is no row.
    expect(calls()).toHaveLength(reason === 'not-configured' ? 0 : 1);
  });

  it('Scribe failed: the dictation-final row records the reason and status', async () => {
    transcribe.mockResolvedValue({ ok: false, reason: 'quota', status: 429 });
    await upload();
    expect(calls()).toMatchObject([{ feature: 'dictation-final', outcome: 'quota', meta: JSON.stringify({ status: 429 }) }]);
  });
});

describe('GET /api/transcribe', () => {
  it('signed in: answers 204 without calling Scribe', async () => {
    const res = await route.GET(new NextRequest('http://localhost:3000/api/transcribe'));
    expect(res.status).toBe(204);
    expect(transcribe).not.toHaveBeenCalled();
  });
});
