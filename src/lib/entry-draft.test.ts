import { describe, expect, it } from 'vitest';
import type { EntryWithVersion } from '@/db/queries/entries';
import {
  draftKey,
  draftPeriod,
  draftSchema,
  draftSnapshot,
  editDraftKey,
  snapshotsEqual,
  versionSnapshot,
  type EntrySnapshot,
} from './entry-draft';
import { DRAFT_KEY_PREFIX } from './offline';

function snapshot(over: Partial<EntrySnapshot> = {}): EntrySnapshot {
  return {
    text: 'Ma sétáltam.',
    mood: 4,
    energy: 3,
    tags: ['munka', 'család'],
    emotions: ['öröm', 'hála'],
    qaPairs: [{ question: 'Mi ment jól?', answer: 'A séta' }],
    period: null,
    ...over,
  };
}

function version(over: Partial<EntryWithVersion['version']> = {}): EntryWithVersion['version'] {
  const chip = (name: string) => ({ id: name, name, display_name: name, color: '#888' });
  return {
    id: 'v1',
    entry_id: 'e1',
    version_number: 1,
    entry_date: '2026-12-10',
    text: 'Ma sétáltam.',
    mood_score: 4,
    energy_score: 3,
    kind: 'daily',
    period_start: null,
    edited_at: 0,
    tags: [chip('munka'), chip('család')],
    emotions: [chip('öröm'), chip('hála')].map((e) => ({ ...e, emoji: null })),
    qa_pairs: [
      { position: 0, question: 'Mi ment jól?', answer: 'A séta' },
      { position: 1, question: 'Mi volt nehéz?', answer: '' },
    ],
    ...over,
  };
}

describe('draft keys', () => {
  it('keeps the original daily key format, so older drafts still load', () => {
    expect(draftKey('daily', '2026-12-10')).toBe(`${DRAFT_KEY_PREFIX}2026-12-10`);
  });

  it('gives a new summary one fixed key whatever its end date', () => {
    expect(draftKey('summary', '2026-12-10')).toBe(draftKey('summary', '2026-11-30'));
  });

  it('gives each of the three namespaces a different key', () => {
    const keys = [draftKey('daily', '2026-12-10'), draftKey('summary', '2026-12-10'), editDraftKey('e1')];
    expect(new Set(keys).size).toBe(3);
  });
});

describe('draftSchema', () => {
  it('parses a draft written before the period, version and date fields existed', () => {
    const old = { text: 'régi', mood: 2, tags: ['munka'] };
    expect(draftSchema.safeParse(old).success).toBe(true);
  });

  it('accepts a qaPair with and without a placeholder', () => {
    const parsed = draftSchema.parse({
      qaPairs: [
        { question: 'A?', answer: '' },
        { question: 'B?', answer: '', placeholder: 'Kezdd így…' },
      ],
    });
    expect(parsed.qaPairs).toEqual([
      { question: 'A?', answer: '' },
      { question: 'B?', answer: '', placeholder: 'Kezdd így…' },
    ]);
  });

  it('refuses a malformed period day', () => {
    expect(draftSchema.safeParse({ periodStart: '2026-12-1' }).success).toBe(false);
  });
});

describe('draftPeriod', () => {
  it('restores both ends of a summary period together', () => {
    const d = { periodStart: '2026-12-01', entryDate: '2026-12-07' };
    expect(draftPeriod(d, true)).toEqual({ from: '2026-12-01', to: '2026-12-07' });
  });

  it('gives nothing for a missing end, an inverted range or a daily entry', () => {
    expect(draftPeriod({ periodStart: '2026-12-01' }, true)).toBeNull();
    expect(draftPeriod({ periodStart: '2026-12-08', entryDate: '2026-12-07' }, true)).toBeNull();
    expect(draftPeriod({ periodStart: '2026-12-01', entryDate: '2026-12-07' }, false)).toBeNull();
  });
});

describe('snapshots', () => {
  it('a saved version and a draft of the same content are equal', () => {
    const d = {
      text: 'Ma sétáltam.',
      mood: 4,
      energy: 3,
      tags: ['munka', 'család'],
      emotions: ['öröm', 'hála'],
      qaPairs: [{ question: 'Mi ment jól?', answer: 'A séta' }],
    };
    expect(snapshotsEqual(versionSnapshot(version()), draftSnapshot(d, false))).toBe(true);
  });

  it('a placeholder is not a change', () => {
    const a = { ...snapshot(), qaPairs: [{ question: 'Mi ment jól?', answer: 'A séta', placeholder: 'Kezdd így…' }] };
    const b = { ...snapshot(), qaPairs: [{ question: 'Mi ment jól?', answer: 'A séta' }] };
    expect(snapshotsEqual(draftSnapshot(a, false), draftSnapshot(b, false))).toBe(true);
  });

  it('an unanswered or blank-answered question is not a change', () => {
    const withExtra = snapshot();
    const d = {
      ...withExtra,
      qaPairs: [...withExtra.qaPairs, { question: 'Holnap?', answer: '   ' }],
    };
    expect(snapshotsEqual(snapshot(), draftSnapshot(d, false))).toBe(true);
  });

  it('an answer that differs only in surrounding whitespace is not a change', () => {
    const d = { ...snapshot(), qaPairs: [{ question: 'Mi ment jól?', answer: ' A séta\n' }] };
    expect(snapshotsEqual(snapshot(), draftSnapshot(d, false))).toBe(true);
  });

  it('reordering tags, emotions or questions is a change', () => {
    expect(snapshotsEqual(snapshot(), snapshot({ tags: ['család', 'munka'] }))).toBe(false);
    expect(snapshotsEqual(snapshot(), snapshot({ emotions: ['hála', 'öröm'] }))).toBe(false);
    const two = [
      { question: 'A?', answer: 'a' },
      { question: 'B?', answer: 'b' },
    ];
    expect(snapshotsEqual(snapshot({ qaPairs: two }), snapshot({ qaPairs: [two[1], two[0]] }))).toBe(
      false,
    );
  });

  it('a moved summary period is a change', () => {
    const a = snapshot({ period: { from: '2026-12-01', to: '2026-12-07' } });
    const b = snapshot({ period: { from: '2026-12-02', to: '2026-12-07' } });
    expect(snapshotsEqual(a, b)).toBe(false);
  });

  it('a summary version carries its period, a daily one none', () => {
    expect(versionSnapshot(version()).period).toBeNull();
    const summary = versionSnapshot(version({ kind: 'summary', period_start: '2026-12-01' }));
    expect(summary.period).toEqual({ from: '2026-12-01', to: '2026-12-10' });
  });
});
