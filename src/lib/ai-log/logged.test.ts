import type Anthropic from '@anthropic-ai/sdk';
import { createHash } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { db } from '@/db/client';
import * as aiCallQueries from '@/db/queries/ai-calls';
import { aiCalls } from '@/db/schema';
import type { AiRequest } from '@/lib/ai/ask';
import * as placeholders from './placeholders';

// The database is this file's in-memory one; ELEVENLABS_API_KEY is an invented
// key so that transcribe reaches the fake fetch.
const mockEnv = vi.hoisted((): { DATABASE_URL?: string; ELEVENLABS_API_KEY?: string } => ({
  DATABASE_URL: process.env.DATABASE_URL,
}));
vi.mock('@/env', () => ({ env: mockEnv }));

const { askLogged, transcribeLogged } = await import('./logged');
const { refToken } = placeholders;

const create = vi.fn();
const client = { messages: { create } } as unknown as Anthropic;
const entryText = 'Walked along the river until the light went out.';
const request: AiRequest<z.ZodObject<{ a: z.ZodString }>> = {
  system: 'You write journaling questions.',
  user: `Day 1:\n${entryText}\nDraft: hi`,
  maxTokens: 100,
  output: z.object({ a: z.string() }),
};
const reply = JSON.stringify({ a: 'Why the river?' });

function message() {
  return {
    content: [{ type: 'text', text: reply }],
    stop_reason: 'end_turn',
    usage: {
      input_tokens: 1000,
      output_tokens: 200,
      cache_read_input_tokens: 0,
      cache_creation_input_tokens: 500,
      output_tokens_details: { thinking_tokens: 50 },
    },
  };
}

function rows() {
  return db.select().from(aiCalls).all();
}

const fetchMock = vi.fn();

beforeEach(() => {
  db.delete(aiCalls).run();
  mockEnv.ELEVENLABS_API_KEY = 'test-key';
  create.mockReset();
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('askLogged', () => {
  it('records a successful call with its tokens, cost, prompts and reply', async () => {
    create.mockResolvedValue(message());
    const ref = { token: refToken('ev', 'v1', 'text'), value: entryText };
    const answer = await askLogged('questions', client, 'claude-opus-5-5', request, {}, { refs: [ref], meta: { count: 1 } });

    expect(answer.ok).toBe(true);
    expect(answer.text).toBe(reply);
    const [row] = rows();
    expect(rows()).toHaveLength(1);
    expect(answer.callId).toBe(row.id);
    expect(row).toMatchObject({
      provider: 'anthropic',
      model: 'claude-opus-5-5',
      feature: 'questions',
      outcome: 'ok',
      system_hash: createHash('sha256').update(request.system).digest('hex'),
      user_text: `Day 1:\n${ref.token}\nDraft: hi`,
      placeholders: true,
      user_text_sha256: createHash('sha256').update(request.user).digest('hex'),
      response_text: reply,
      stop_reason: 'end_turn',
      input_tokens: 1000,
      output_tokens: 200,
      cache_read_tokens: 0,
      cache_write_tokens: 500,
      thinking_tokens: 50,
      audio_ms: null,
      audio_bytes: null,
      credits: null,
      meta: JSON.stringify({ count: 1 }),
    });
    // (1000·4 + 200·20 + 500·5) / 1e6
    expect(row.cost_usd).toBeCloseTo(0.0105, 10);
    expect(row.duration_ms).toBeGreaterThanOrEqual(0);
  });

  it('records a failed answer with its error code and the billed tokens', async () => {
    create.mockResolvedValue({ ...message(), content: [{ type: 'text', text: 'not json' }] });
    const answer = await askLogged('emotions', client, 'claude-opus-5-5', request, {});
    expect(answer.ok).toBe(false);
    const [row] = rows();
    expect(answer.callId).toBe(row.id);
    expect(row).toMatchObject({ outcome: 'validation_failed', response_text: 'not json', input_tokens: 1000, placeholders: false });
    expect(row.cost_usd).not.toBeNull();
    expect(row.user_text).toBe(request.user);
  });

  it('records a thrown call by its error name with no cost, and rethrows', async () => {
    class APIConnectionTimeoutError extends Error {
      name = 'APIConnectionTimeoutError';
    }
    create.mockRejectedValue(new APIConnectionTimeoutError('secret prompt in here'));
    await expect(askLogged('questions', client, 'claude-opus-5-5', request, {})).rejects.toThrow(APIConnectionTimeoutError);
    const [row] = rows();
    expect(row).toMatchObject({
      outcome: 'APIConnectionTimeoutError',
      cost_usd: null,
      input_tokens: null,
      output_tokens: null,
      response_text: null,
      stop_reason: null,
      user_text: request.user,
    });
  });

  it('records a thrown non-Error as exception', async () => {
    create.mockRejectedValue('boom');
    await expect(askLogged('questions', client, 'claude-opus-5-5', request, {})).rejects.toBe('boom');
    expect(rows()[0].outcome).toBe('exception');
  });

  it('stores the raw user message when compression throws', async () => {
    create.mockResolvedValue(message());
    vi.spyOn(placeholders, 'compressPrompt').mockImplementation(() => {
      throw new Error('bug');
    });
    const ref = { token: refToken('ev', 'v1', 'text'), value: entryText };
    const answer = await askLogged('questions', client, 'claude-opus-5-5', request, {}, { refs: [ref] });
    expect(answer.ok).toBe(true);
    expect(rows()).toHaveLength(1);
    expect(rows()[0]).toMatchObject({ outcome: 'ok', user_text: request.user, placeholders: false, user_text_sha256: null });
  });

  it('still returns the answer when the log row cannot be written', async () => {
    create.mockResolvedValue(message());
    class SqliteError extends Error {
      name = 'SqliteError';
    }
    vi.spyOn(aiCallQueries, 'recordAiCall').mockImplementation(() => {
      throw new SqliteError('database is locked');
    });
    const answer = await askLogged('questions', client, 'claude-opus-5-5', request, {});
    expect(answer.ok).toBe(true);
    expect(console.error).toHaveBeenCalledWith('[ai-log]', 'SqliteError');
  });
});

describe('transcribeLogged', () => {
  const audio = new Blob(['12345'], { type: 'audio/webm' });

  it('records the transcript, the audio length and size, and its credits', async () => {
    fetchMock.mockResolvedValue(Response.json({ text: 'Szia', audio_duration_secs: 60 }));
    const result = await transcribeLogged('dictation-final', audio, 'a.webm', 'hu');
    expect(result).toEqual({ ok: true, text: 'Szia', audioMs: 60_000 });
    expect(rows()[0]).toMatchObject({
      provider: 'elevenlabs',
      model: 'scribe_v2',
      feature: 'dictation-final',
      outcome: 'ok',
      system_hash: null,
      user_text: null,
      response_text: 'Szia',
      audio_ms: 60_000,
      audio_bytes: 5,
      credits: 33,
      cost_usd: 0,
      input_tokens: null,
    });
  });

  it('leaves credits and dollars unknown when Scribe does not say how long the audio was', async () => {
    fetchMock.mockResolvedValue(Response.json({ text: 'Szia' }));
    await transcribeLogged('dictation-preview', audio, 'a.webm', 'hu');
    expect(rows()[0]).toMatchObject({ outcome: 'ok', audio_ms: null, credits: null, cost_usd: null });
  });

  it('records a failure by its reason and status', async () => {
    fetchMock.mockResolvedValue(new Response('boom', { status: 500 }));
    const result = await transcribeLogged('dictation-final', audio, 'a.webm', 'hu');
    expect(result).toEqual({ ok: false, reason: 'failed', status: 500 });
    expect(rows()[0]).toMatchObject({ outcome: 'failed', meta: JSON.stringify({ status: 500 }), response_text: null, credits: null });
  });

  it('records a thrown request by its error name, never its message', async () => {
    fetchMock.mockRejectedValue(new DOMException('timed out after 30000 ms', 'TimeoutError'));
    const result = await transcribeLogged('dictation-final', audio, 'a.webm', 'hu');
    expect(result).toEqual({ ok: false, reason: 'failed', error: 'TimeoutError' });
    expect(rows()[0]).toMatchObject({ outcome: 'failed', meta: JSON.stringify({ error: 'TimeoutError' }) });
  });

  it('keeps meta on the row, on success and merged with a failure', async () => {
    const meta = { recordingId: '0f8fad5b-d9cb-469f-a165-70867728950e', target: 'transcript' };
    fetchMock.mockResolvedValueOnce(Response.json({ text: 'Szia' }));
    await transcribeLogged('dictation-final', audio, 'a.webm', 'hu', meta);
    fetchMock.mockResolvedValueOnce(new Response('boom', { status: 500 }));
    await transcribeLogged('dictation-final', audio, 'a.webm', 'hu', meta);
    expect(rows().map((r) => r.meta)).toEqual([JSON.stringify(meta), JSON.stringify({ ...meta, status: 500 })]);
  });

  it('writes no row when Scribe is not configured: nothing was sent', async () => {
    mockEnv.ELEVENLABS_API_KEY = undefined;
    expect(await transcribeLogged('dictation-final', audio, 'a.webm', 'hu')).toEqual({ ok: false, reason: 'not-configured' });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(rows()).toEqual([]);
  });

  it('still returns the transcript when the log row cannot be written', async () => {
    fetchMock.mockResolvedValue(Response.json({ text: 'Szia', audio_duration_secs: 1 }));
    vi.spyOn(aiCallQueries, 'recordAiCall').mockImplementation(() => {
      throw new Error('locked');
    });
    expect(await transcribeLogged('dictation-final', audio, 'a.webm', 'hu')).toEqual({ ok: true, text: 'Szia', audioMs: 1000 });
    expect(console.error).toHaveBeenCalledWith('[ai-log]', 'Error');
  });
});
