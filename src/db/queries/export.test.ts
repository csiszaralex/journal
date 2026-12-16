import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '@/db/client';
import { aiCalls, aiProfileNoteEvents, aiProfileNotes, profileVersions, userProfileFacts } from '@/db/schema';
import { getAiCallsForExport, getAiNotesForExport, getProfileFactsForExport, getProfileVersionsForExport } from './export';

beforeEach(() => {
  db.delete(aiProfileNoteEvents).run();
  db.delete(aiProfileNotes).run();
  db.delete(profileVersions).run();
  db.delete(aiCalls).run();
  db.delete(userProfileFacts).run();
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
    expect(exported[0]).toMatchObject({ id: 'v1', bio: 'one', qa: [], facts: [], locked_at: 1 });
    expect(exported[1]).toMatchObject({ id: 'v2', bio: 'two', qa: qa2, locked_at: null });
  });
});

describe('profile facts in the export', () => {
  it('exports the facts by position and the facts of each version as an array', () => {
    db.insert(userProfileFacts)
      .values([
        { position: 1, text: 'second', created_at: 1, updated_at: 1 },
        { position: 0, text: 'first', created_at: 1, updated_at: 1 },
      ])
      .run();
    expect(getProfileFactsForExport().map((f) => f.text)).toEqual(['first', 'second']);

    const facts = [{ position: 0, text: 'first' }];
    db.insert(profileVersions)
      .values({ id: 'v1', version_number: 1, bio: '', qa: '[]', facts: JSON.stringify(facts), created_at: 1, updated_at: 1, locked_at: null })
      .run();
    expect(getProfileVersionsForExport()[0].facts).toEqual(facts);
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

describe('getAiNotesForExport', () => {
  it('exports notes of every status oldest first, each with its events oldest first', () => {
    db.insert(aiProfileNotes)
      .values([
        { id: 'n2', kind: 'asking', text: 'asked', status: 'deleted', created_at: 20, updated_at: 30 },
        { id: 'n1', kind: 'value', text: 'valued', status: 'live', created_at: 10, updated_at: 15 },
      ])
      .run();
    // Inserted newest first: the order must come from `at`.
    db.insert(aiProfileNoteEvents)
      .values([
        { id: 'e2', note_id: 'n1', op: 'update', text: 'valued', reason: 'r', at: 15 },
        { id: 'e1', note_id: 'n1', op: 'add', text: 'valued first', reason: 'r', at: 10 },
        { id: 'e3', note_id: 'n2', op: 'user_delete', text: 'asked', at: 30 },
      ])
      .run();

    const exported = getAiNotesForExport();
    expect(exported.map((n) => [n.id, n.status])).toEqual([
      ['n1', 'live'],
      ['n2', 'deleted'],
    ]);
    expect(exported[0].events.map((e) => e.id)).toEqual(['e1', 'e2']);
    expect(exported[1].events).toEqual([
      expect.objectContaining({ id: 'e3', op: 'user_delete', reason: null, entry_version_id: null, ai_call_id: null }),
    ]);
  });
});
