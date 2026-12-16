import { createHash } from 'node:crypto';
import { beforeEach, describe, expect, it } from 'vitest';
import { refToken } from '@/lib/ai-log/placeholders';
import { db } from '../client';
import { aiCalls, aiSystemPrompts, profileVersions } from '../schema';
import {
  getSystemPrompt,
  listAiCalls,
  recordAiCall,
  resolvePromptRef,
  resolvePromptToken,
  summarizeAiCalls,
  type NewAiCall,
} from './ai-calls';
import { createEntry } from './entries';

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
    user_text_sha256: null,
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

describe('listAiCalls', () => {
  it('counts a call by its Budapest month: 23:30 UTC on 30 November is December', () => {
    recordAiCall(call({ started_at: Date.parse('2026-11-30T23:30:00Z') }));
    expect(listAiCalls({ month: '2026-12', page: 1, limit: 50 }).total).toBe(1);
    expect(listAiCalls({ month: '2026-11', page: 1, limit: 50 }).total).toBe(0);
  });

  it('keeps the last Budapest minute of a month in that month', () => {
    recordAiCall(call({ started_at: Date.parse('2026-11-30T22:59:59Z') }));
    expect(listAiCalls({ month: '2026-11', page: 1, limit: 50 }).total).toBe(1);
    expect(listAiCalls({ month: '2026-12', page: 1, limit: 50 }).total).toBe(0);
  });

  it('filters by feature and by provider', () => {
    const at = Date.parse('2026-12-05T10:00:00Z');
    recordAiCall(call({ started_at: at, feature: 'questions' }));
    recordAiCall(call({ started_at: at, feature: 'emotions' }));
    recordAiCall(call({ started_at: at, provider: 'elevenlabs', model: 'scribe_v2', feature: 'dictation-final', system: null }));

    const byFeature = listAiCalls({ month: '2026-12', feature: 'emotions', page: 1, limit: 50 });
    expect(byFeature.total).toBe(1);
    expect(byFeature.items.map((r) => r.feature)).toEqual(['emotions']);

    const byProvider = listAiCalls({ month: '2026-12', provider: 'anthropic', page: 1, limit: 50 });
    expect(byProvider.total).toBe(2);
    expect(byProvider.items.every((r) => r.provider === 'anthropic')).toBe(true);
  });

  it('lists newest first and pages', () => {
    for (let day = 1; day <= 3; day++) {
      recordAiCall(call({ started_at: Date.parse(`2026-12-0${day}T10:00:00Z`), outcome: `d${day}` }));
    }
    const first = listAiCalls({ month: '2026-12', page: 1, limit: 2 });
    expect(first.total).toBe(3);
    expect(first.items.map((r) => r.outcome)).toEqual(['d3', 'd2']);
    expect(listAiCalls({ month: '2026-12', page: 2, limit: 2 }).items.map((r) => r.outcome)).toEqual(['d1']);
  });

  it('serves the last page for a page past the end, however large', () => {
    for (let day = 1; day <= 3; day++) {
      recordAiCall(call({ started_at: Date.parse(`2026-12-0${day}T10:00:00Z`), outcome: `d${day}` }));
    }
    for (const page of [3, Number.MAX_SAFE_INTEGER]) {
      const result = listAiCalls({ month: '2026-12', page, limit: 2 });
      expect(result.page).toBe(2);
      expect(result.items.map((r) => r.outcome)).toEqual(['d1']);
    }
    expect(listAiCalls({ month: '2026-11', page: 5, limit: 2 })).toEqual({ items: [], total: 0, page: 1 });
  });
});

describe('summarizeAiCalls', () => {
  it('sums cost and credits per provider and counts the rows without a cost as unknown', () => {
    const at = Date.parse('2026-12-05T10:00:00Z');
    recordAiCall(call({ started_at: at, cost_usd: 0.25 }));
    recordAiCall(call({ started_at: at, cost_usd: 0.5 }));
    recordAiCall(call({ started_at: at, cost_usd: null, outcome: 'APIConnectionError' }));
    const scribe = { provider: 'elevenlabs', model: 'scribe_v2', feature: 'dictation-final', system: null } as const;
    recordAiCall(call({ ...scribe, started_at: at, cost_usd: 0, credits: 33 }));
    recordAiCall(call({ ...scribe, started_at: at, cost_usd: 0, credits: 16.5 }));
    recordAiCall(call({ ...scribe, started_at: at, cost_usd: null, credits: null, outcome: 'upstream' }));
    // Another month: not counted.
    recordAiCall(call({ started_at: Date.parse('2026-11-05T10:00:00Z'), cost_usd: 100 }));

    const summary = summarizeAiCalls({ month: '2026-12' });
    const byProvider = Object.fromEntries(summary.map((s) => [s.provider, s]));
    expect(byProvider.anthropic).toEqual({ provider: 'anthropic', calls: 3, costUsd: 0.75, credits: 0, unknownCost: 1 });
    expect(byProvider.elevenlabs).toEqual({ provider: 'elevenlabs', calls: 3, costUsd: 0, credits: 49.5, unknownCost: 1 });
  });

  it('applies the feature and provider filters', () => {
    const at = Date.parse('2026-12-05T10:00:00Z');
    recordAiCall(call({ started_at: at, feature: 'questions', cost_usd: 1 }));
    recordAiCall(call({ started_at: at, feature: 'emotions', cost_usd: 2 }));
    recordAiCall(call({ started_at: at, provider: 'elevenlabs', model: 'scribe_v2', feature: 'dictation-final', system: null }));
    expect(summarizeAiCalls({ month: '2026-12', feature: 'emotions' })).toEqual([
      { provider: 'anthropic', calls: 1, costUsd: 2, credits: 0, unknownCost: 0 },
    ]);
    expect(summarizeAiCalls({ month: '2026-12', provider: 'elevenlabs' }).map((s) => s.provider)).toEqual(['elevenlabs']);
  });
});

describe('getSystemPrompt', () => {
  it('returns the stored text by its hash, and null for an unknown hash', () => {
    recordAiCall(call({ system: 'Be brief.' }));
    const hash = db.select().from(aiCalls).get()!.system_hash!;
    expect(getSystemPrompt(hash)).toBe('Be brief.');
    expect(getSystemPrompt('0'.repeat(64))).toBeNull();
  });
});

describe('resolvePromptToken', () => {
  const qa = [
    { position: 0, question: 'Where do you live?', answer: 'In a small town by the lake.' },
    // A repeated position: the first one in the array is the one compressPrompt replaced.
    { position: 1, question: 'What do you do?', answer: 'I build software.' },
    { position: 1, question: 'Duplicate', answer: 'Not this one.' },
  ];

  // createEntry allows one daily entry per day, so every seed takes the next day.
  let day = 10;

  function seed() {
    const entryDate = `2026-12-${day++}`;
    const entry = createEntry({
      entry_date: entryDate,
      text: 'A long walk in the frosty park.',
      qa_pairs: [
        { position: 0, question: 'How did it feel?', answer: 'Calm and quiet.' },
        { position: 2, question: 'What next?', answer: 'Another walk tomorrow.' },
      ],
    });
    db.insert(profileVersions)
      .values({ id: 'pv1', version_number: 4, bio: 'I write every evening.', qa: JSON.stringify(qa), facts: JSON.stringify([{ position: 3, text: 'Has two cats.' }]), created_at: 1, updated_at: 1, locked_at: 1 })
      .run();
    return entry.version.id;
  }

  beforeEach(() => {
    db.delete(profileVersions).run();
  });

  it('resolves entry version text and a pair answer by its stored position', () => {
    const versionId = seed();
    expect(resolvePromptToken(refToken('ev', versionId, 'text'))).toBe('A long walk in the frosty park.');
    expect(resolvePromptToken(refToken('ev', versionId, 'qa.2.answer'))).toBe('Another walk tomorrow.');
    expect(resolvePromptToken(refToken('ev', versionId, 'qa.1.answer'))).toBeNull();
  });

  it('resolves a profile version bio and its qa by position, taking the first item with it', () => {
    seed();
    expect(resolvePromptToken(refToken('pv', 'pv1', 'bio'))).toBe('I write every evening.');
    expect(resolvePromptToken(refToken('pv', 'pv1', 'qa.0.answer'))).toBe('In a small town by the lake.');
    expect(resolvePromptToken(refToken('pv', 'pv1', 'qa.1.answer'))).toBe('I build software.');
    expect(resolvePromptToken(refToken('pv', 'pv1', 'qa.1.question'))).toBe('What do you do?');
  });

  it('resolves a bio and a fact stored with edge whitespace to the trimmed text the prompt renders', () => {
    db.insert(profileVersions)
      .values({ id: 'pv-pad', version_number: 9, bio: '  Padded bio text here.\n', qa: '[]', facts: JSON.stringify([{ position: 0, text: ' Padded fact. ' }]), created_at: 1, updated_at: 1, locked_at: 1 })
      .run();
    expect(resolvePromptToken(refToken('pv', 'pv-pad', 'bio'))).toBe('Padded bio text here.');
    expect(resolvePromptToken(refToken('pv', 'pv-pad', 'facts.0'))).toBe('Padded fact.');
  });

  it('resolves a profile version fact by its stored position', () => {
    seed();
    expect(resolvePromptToken(refToken('pv', 'pv1', 'facts.3'))).toBe('Has two cats.');
    expect(resolvePromptToken(refToken('pv', 'pv1', 'facts.0'))).toBeNull();
  });

  it('returns null for an unknown id, field or token shape', () => {
    seed();
    expect(resolvePromptToken(refToken('ev', 'missing', 'text'))).toBeNull();
    expect(resolvePromptToken(refToken('pv', 'missing', 'bio'))).toBeNull();
    expect(resolvePromptToken(refToken('pv', 'pv1', 'colour'))).toBeNull();
    expect(resolvePromptToken('⟦nonsense⟧')).toBeNull();
  });

  it('names where the text came from: the entry day and version, or the profile version', () => {
    const versionId = seed();
    const entryDate = `2026-12-${day - 1}`;
    expect(resolvePromptRef(refToken('ev', versionId, 'text'))?.source).toEqual({ kind: 'entry', day: entryDate, version: 1 });
    expect(resolvePromptRef(refToken('pv', 'pv1', 'bio'))?.source).toEqual({ kind: 'profile', version: 4 });
  });
});
