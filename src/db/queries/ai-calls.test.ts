import { createHash } from 'node:crypto';
import { beforeEach, expect, it } from 'vitest';
import { db } from '../client';
import { aiCalls, aiSystemPrompts } from '../schema';
import { recordAiCall, type NewAiCall } from './ai-calls';

function call(overrides: Partial<NewAiCall> = {}): NewAiCall {
  return {
    started_at: 1_800_000_000_000,
    duration_ms: 1234,
    provider: 'anthropic',
    model: 'claude-opus-5-5',
    feature: 'questions',
    outcome: 'ok',
    system: 'You are a journaling assistant.',
    user_text: 'Day 1: a walk.',
    placeholders: false,
    response_text: '{"a":1}',
    stop_reason: 'end_turn',
    input_tokens: 10,
    output_tokens: 5,
    cache_read_tokens: 0,
    cache_write_tokens: 100,
    thinking_tokens: 2,
    audio_ms: null,
    audio_bytes: null,
    cost_usd: 0.0006,
    credits: null,
    meta: JSON.stringify({ count: 3 }),
    ...overrides,
  };
}

beforeEach(() => {
  // Calls first: they refer to the system prompts.
  db.delete(aiCalls).run();
  db.delete(aiSystemPrompts).run();
});

it('stores a system prompt once, however many calls use it', () => {
  recordAiCall(call());
  recordAiCall(call());
  const prompts = db.select().from(aiSystemPrompts).all();
  expect(prompts).toHaveLength(1);
  expect(prompts[0].hash).toBe(createHash('sha256').update('You are a journaling assistant.').digest('hex'));
  expect(prompts[0].text).toBe('You are a journaling assistant.');
});

it('round-trips a call row', () => {
  const { system, ...rest } = call({ feature: 'emotions', placeholders: true });
  recordAiCall({ ...rest, system });
  const rows = db.select().from(aiCalls).all();
  expect(rows).toHaveLength(1);
  const { id, system_hash, ...stored } = rows[0];
  expect(id).toEqual(expect.any(String));
  expect(system_hash).toBe(createHash('sha256').update(system!).digest('hex'));
  expect(stored).toEqual(rest);
});

it('stores a call without a system prompt with a null hash', () => {
  recordAiCall(call({ provider: 'elevenlabs', model: 'scribe_v2', system: null, user_text: null }));
  expect(db.select().from(aiCalls).get()?.system_hash).toBeNull();
});
