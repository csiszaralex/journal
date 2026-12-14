import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '@/db/client';
import { aiCalls, profileVersions } from '@/db/schema';
import { getAiCallsForExport, getProfileVersionsForExport } from './export';

beforeEach(() => {
  db.delete(profileVersions).run();
  db.delete(aiCalls).run();
});

describe('getProfileVersionsForExport', () => {
  it('returns every version oldest first, with qa as an array', () => {
    const qa2 = [{ position: 0, question: 'q', answer: 'a' }];
    // Inserted newest first: the order must come from version_number.
    db.insert(profileVersions)
      .values([
        { id: 'v2', version_number: 2, bio: 'two', qa: JSON.stringify(qa2), created_at: 2, updated_at: 3, locked_at: null },
        { id: 'v1', version_number: 1, bio: 'one', qa: '[]', created_at: 1, updated_at: 1, locked_at: 1 },
      ])
      .run();

    const exported = getProfileVersionsForExport();
    expect(exported.map((v) => v.version_number)).toEqual([1, 2]);
    expect(exported[0]).toMatchObject({ id: 'v1', bio: 'one', qa: [], locked_at: 1 });
    expect(exported[1]).toMatchObject({ id: 'v2', bio: 'two', qa: qa2, locked_at: null });
  });
});

describe('getAiCallsForExport', () => {
  it('returns every call oldest first with the numbers only, no text', () => {
    const base = { duration_ms: 10, provider: 'anthropic', model: 'm', feature: 'questions', outcome: 'ok' } as const;
    // Inserted newest first: the order must come from started_at.
    db.insert(aiCalls)
      .values([
        { ...base, id: 'b', started_at: 2, user_text: 'secret', response_text: 'reply', meta: '{}', input_tokens: 5, cost_usd: 0.5 },
        { ...base, id: 'a', started_at: 1, audio_ms: 300, credits: 2 },
      ])
      .run();

    const exported = getAiCallsForExport();
    expect(exported.map((c) => c.started_at)).toEqual([1, 2]);
    expect(Object.keys(exported[1])).toEqual([
      'started_at', 'duration_ms', 'provider', 'model', 'feature', 'outcome',
      'input_tokens', 'output_tokens', 'cache_read_tokens', 'cache_write_tokens',
      'thinking_tokens', 'audio_ms', 'cost_usd', 'credits',
    ]);
    expect(exported[1]).toMatchObject({ input_tokens: 5, cost_usd: 0.5 });
    expect(exported[0]).toMatchObject({ audio_ms: 300, credits: 2 });
  });
});
