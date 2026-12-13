import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mockEnv: { ELEVENLABS_API_KEY?: string } = {};
vi.mock('@/env', () => ({ env: mockEnv }));

const { transcribe } = await import('./scribe');

const audio = new Blob(['x'], { type: 'audio/webm' });
const fetchMock = vi.fn();

beforeEach(() => {
  mockEnv.ELEVENLABS_API_KEY = 'test-key';
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

describe('transcribe', () => {
  it('sends scribe_v2, the language and no audio events', async () => {
    fetchMock.mockResolvedValue(Response.json({ text: 'Szia' }));
    await transcribe(audio, 'a.webm', 'hu');
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://api.elevenlabs.io/v1/speech-to-text');
    expect(init.method).toBe('POST');
    expect(init.headers['xi-api-key']).toBe('test-key');
    const form = init.body as FormData;
    expect([...form.keys()].sort()).toEqual(['file', 'language_code', 'model_id', 'tag_audio_events']);
    expect(form.get('model_id')).toBe('scribe_v2');
    expect(form.get('language_code')).toBe('hu');
    expect(form.get('tag_audio_events')).toBe('false');
    expect(form.get('file')).toBeInstanceOf(Blob);
  });

  it('returns the text and the audio length', async () => {
    fetchMock.mockResolvedValue(Response.json({ text: 'Szia', audio_duration_secs: 12.5 }));
    expect(await transcribe(audio, 'a.webm', 'hu')).toEqual({ ok: true, text: 'Szia', audioMs: 12_500 });
  });

  it('leaves the audio length unknown when the answer does not give it', async () => {
    fetchMock.mockResolvedValue(Response.json({ text: 'Szia' }));
    expect(await transcribe(audio, 'a.webm', 'hu')).toEqual({ ok: true, text: 'Szia', audioMs: null });
  });

  it('is not configured without a key, and sends nothing', async () => {
    mockEnv.ELEVENLABS_API_KEY = undefined;
    expect(await transcribe(audio, 'a.webm', 'en')).toEqual({ ok: false, reason: 'not-configured' });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('reports used-up credits as quota', async () => {
    // Shape: help.elevenlabs.io/hc/en-us/articles/19572237925521 (HTTP 401,
    // detail.status "quota_exceeded"); the official API error pages were not
    // reachable, so the match is on status plus a body naming quota or credits.
    fetchMock.mockResolvedValue(
      Response.json(
        { detail: { code: 'quota_exceeded', status: 'quota_exceeded', message: 'You have 0 credits remaining' } },
        { status: 401 },
      ),
    );
    expect(await transcribe(audio, 'a.webm', 'en')).toEqual({ ok: false, reason: 'quota', status: 401 });
  });

  it('does not take a bad key for a quota problem', async () => {
    fetchMock.mockResolvedValue(
      Response.json({ detail: { status: 'invalid_api_key', message: 'Invalid API key' } }, { status: 401 }),
    );
    expect(await transcribe(audio, 'a.webm', 'en')).toEqual({ ok: false, reason: 'failed', status: 401 });
  });

  it('does not read a quota word in a 500 as quota', async () => {
    fetchMock.mockResolvedValue(new Response('credit service down', { status: 500 }));
    expect(await transcribe(audio, 'a.webm', 'en')).toEqual({ ok: false, reason: 'failed', status: 500 });
  });

  it('reports a timeout as failed without a status, naming the error', async () => {
    fetchMock.mockRejectedValue(new DOMException('timed out', 'TimeoutError'));
    expect(await transcribe(audio, 'a.webm', 'en')).toEqual({ ok: false, reason: 'failed', error: 'TimeoutError' });
  });

  it('gives the request a timeout signal', async () => {
    fetchMock.mockResolvedValue(Response.json({ text: 'x' }));
    await transcribe(audio, 'a.webm', 'en');
    expect(fetchMock.mock.calls[0][1].signal).toBeInstanceOf(AbortSignal);
  });

  it('reports a server error as failed with its status', async () => {
    fetchMock.mockResolvedValue(new Response('boom', { status: 500 }));
    expect(await transcribe(audio, 'a.webm', 'en')).toEqual({ ok: false, reason: 'failed', status: 500 });
  });

  it('reports a thrown fetch as failed without a status, naming the error but not its message', async () => {
    fetchMock.mockRejectedValue(new TypeError('network'));
    expect(await transcribe(audio, 'a.webm', 'en')).toEqual({ ok: false, reason: 'failed', error: 'TypeError' });
  });

  it('names a thrown non-Error exception', async () => {
    fetchMock.mockRejectedValue('boom');
    expect(await transcribe(audio, 'a.webm', 'en')).toEqual({ ok: false, reason: 'failed', error: 'exception' });
  });
});
