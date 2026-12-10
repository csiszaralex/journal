import { beforeAll, describe, expect, it } from 'vitest';
import { getOrCreateEmotion } from './emotions';
import {
  createEntry,
  getEntry,
  getEntryByDate,
  hasDailyEntryOn,
  listEntries,
  searchEntries,
  softDeleteEntry,
  updateEntry,
  type EntryWithVersion,
} from './entries';
import { getOrCreateTag } from './tags';

// One shared fixture for the read paths; this file's in-memory database holds
// nothing else (see vitest.config.ts).
let first: EntryWithVersion;
let second: EntryWithVersion;
let summary: EntryWithVersion;
let deleted: EntryWithVersion;
let walkTag: string;

beforeAll(() => {
  walkTag = getOrCreateTag('Seta').id;
  const calm = getOrCreateEmotion('Nyugalom').id;
  const tired = getOrCreateEmotion('Faradtsag').id;

  first = createEntry({
    entry_date: '2026-05-01',
    text: 'Hosszu seta a parton.',
    mood_score: 4,
    energy_score: 3,
    tag_ids: [walkTag],
    emotion_ids: [tired, calm],
    qa_pairs: [{ position: 0, question: 'Mi volt a legjobb?', answer: 'A seta.' }],
  });
  // A second version, so the current version is not the first one. Sent whole,
  // as the sync route does: updateEntry inherits omitted scalars but not the
  // tag, emotion and question lists.
  first = updateEntry(first.id, {
    text: 'Hosszu seta a parton, utana tea.',
    tag_ids: [walkTag],
    emotion_ids: [tired, calm],
    qa_pairs: [{ position: 0, question: 'Mi volt a legjobb?', answer: 'A seta.' }],
  })!;
  second = createEntry({ entry_date: '2026-05-02', text: 'Csendes nap.', mood_score: 2 });
  summary = createEntry({
    entry_date: '2026-05-10',
    kind: 'summary',
    period_start: '2026-05-03',
    text: 'Egy het osszefoglaloja, sok seta.',
    mood_score: 3,
  });
  deleted = createEntry({ entry_date: '2026-05-03', text: 'Torolt seta.' });
  softDeleteEntry(deleted.id);
});

describe('getEntry', () => {
  it('returns the current version with its tags, ordered emotions and questions', () => {
    expect(first).toMatchObject({
      id: expect.any(String),
      deleted_at: null,
      version: {
        entry_id: first.id,
        version_number: 2,
        entry_date: '2026-05-01',
        text: 'Hosszu seta a parton, utana tea.',
        mood_score: 4,
        energy_score: 3,
        kind: 'daily',
        period_start: null,
        tags: [{ id: walkTag, name: 'seta', display_name: 'Seta' }],
        emotions: [{ name: 'faradtsag' }, { name: 'nyugalom' }],
        qa_pairs: [{ question: 'Mi volt a legjobb?', answer: 'A seta.' }],
      },
    });
    expect(first.current_version_id).toBe(first.version.id);
  });

  it('returns null for an unknown id', () => {
    expect(getEntry('missing')).toBeNull();
  });
});

describe('getEntryByDate and hasDailyEntryOn', () => {
  it('find only a live daily entry', () => {
    expect(getEntryByDate('2026-05-01')).toEqual(first);
    expect(getEntryByDate('2026-05-10')).toBeNull(); // a summary ends there
    expect(getEntryByDate('2026-05-03')).toBeNull(); // deleted
    expect(hasDailyEntryOn('2026-05-01')).toBe(true);
    expect(hasDailyEntryOn('2026-05-10')).toBe(false);
    expect(hasDailyEntryOn('2026-05-03')).toBe(false);
  });
});

describe('listEntries', () => {
  it('lists live entries newest day first, each exactly as getEntry returns it', () => {
    const rows = listEntries();
    expect(rows.map((e) => e.id)).toEqual([summary.id, second.id, first.id]);
    for (const row of rows) expect(row).toEqual(getEntry(row.id));
  });

  it('filters by day, mood and tag, and pages', () => {
    const ids = (filters: Parameters<typeof listEntries>[0]) => listEntries(filters).map((e) => e.id);
    expect(ids({ from_date: '2026-05-02', to_date: '2026-05-09' })).toEqual([second.id]);
    expect(ids({ min_mood: 3 })).toEqual([summary.id, first.id]);
    expect(ids({ max_mood: 2 })).toEqual([second.id]);
    expect(ids({ tag_ids: [walkTag] })).toEqual([first.id]);
    expect(ids({ page_size: 2, page: 2 })).toEqual([first.id]);
  });

  it('includes deleted entries only when asked', () => {
    expect(listEntries({ include_deleted: true }).map((e) => e.id)).toContain(deleted.id);
  });
});

describe('searchEntries', () => {
  it('matches the current text of live entries, each exactly as getEntry returns it', () => {
    const rows = searchEntries('seta');
    expect(rows.map((e) => e.id).sort()).toEqual([first.id, summary.id].sort());
    for (const row of rows) expect(row).toEqual(getEntry(row.id));
  });

  it('applies the same filters as listEntries', () => {
    expect(searchEntries('seta', { max_mood: 3 }).map((e) => e.id)).toEqual([summary.id]);
    expect(searchEntries('seta', { to_date: '2026-05-05' }).map((e) => e.id)).toEqual([first.id]);
    expect(searchEntries('tea').map((e) => e.id)).toEqual([first.id]);
    expect(searchEntries('csendes', { min_mood: 3 })).toEqual([]);
  });
});
