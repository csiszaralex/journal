import { beforeEach, describe, expect, it, vi } from 'vitest';
import { asc, eq, sql } from 'drizzle-orm';
import { db } from '@/db/client';
import { listLiveNotes, userDeleteNote } from '@/db/queries/ai-notes';
import { createEntry, softDeleteEntry, updateEntry, type EntryWithVersion } from '@/db/queries/entries';
import { setBooleanSetting } from '@/db/queries/settings';
import { aiCalls, aiProfileNoteEvents, aiProfileNotes } from '@/db/schema';
import { refToken } from '@/lib/ai-log/placeholders';
import {
  AI_NOTES_ENABLED,
  AI_NOTES_MAX_OPS,
  AI_NOTES_RECENT_DAYS,
  AI_NOTES_REJECTED_SHOWN,
  AI_NOTES_TIMEOUT_MS,
} from '@/lib/ai-notes-config';
import { shiftDaysISO } from '@/lib/date';

// The runner works against this file's in-memory database; the Anthropic
// client is replaced.
const create = vi.fn();
vi.mock('@/lib/ai/anthropic', () => ({
  getAnthropicClient: () => ({ messages: { create } }),
}));

const { updateProfileNotes } = await import('./ai-notes-runner');

/** Midday in Budapest on `day`, so its journal day is that calendar day. */
const noonOf = (day: string) => new Date(`${day}T12:00:00+01:00`);
const TODAY = '2026-12-15';
const NOW = noonOf(TODAY);

function reply(ops: unknown[]) {
  return {
    content: [{ type: 'text', text: JSON.stringify({ ops }) }],
    stop_reason: 'end_turn',
    usage: { input_tokens: 11, output_tokens: 7 },
  };
}

const add = (text: string) => ({ op: 'add', id: '', kind: 'interest', text, reason: 'Kitalalt indok.' });

function sentUserMessage(call = 0): string {
  return create.mock.calls[call][0].messages[0].content;
}

/** A note's events, oldest first, as stored. */
function eventsOf(noteId: string) {
  return db
    .select()
    .from(aiProfileNoteEvents)
    .where(eq(aiProfileNoteEvents.note_id, noteId))
    .orderBy(asc(aiProfileNoteEvents.at), asc(sql`rowid`))
    .all();
}

function lastCallId(): string {
  return db.select().from(aiCalls).orderBy(sql`rowid desc`).limit(1).all()[0].id;
}

function entryOn(date: string, text = 'Kitalalt bejegyzes a kertrol.'): EntryWithVersion {
  return createEntry({ entry_date: date, text });
}

// Each entry of the tests below gets a day of its own after TODAY (a date
// holds one daily entry), and is written up on that same day.
let cursor = TODAY;
function nextEntry(): EntryWithVersion {
  cursor = shiftDaysISO(cursor, 1);
  return entryOn(cursor, `Kitalalt nap ${cursor}.`);
}
const run = (saved: EntryWithVersion) => updateProfileNotes(saved, 'en', noonOf(saved.version.entry_date));

beforeEach(() => {
  db.delete(aiProfileNoteEvents).run();
  db.delete(aiProfileNotes).run();
  setBooleanSetting(AI_NOTES_ENABLED, true);
  create.mockReset();
  create.mockResolvedValue(reply([]));
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'log').mockImplementation(() => {});
});

describe('updateProfileNotes', () => {
  it('makes no call while the setting is off', async () => {
    setBooleanSetting(AI_NOTES_ENABLED, false);
    await run(nextEntry());
    expect(create).not.toHaveBeenCalled();
  });

  it(`makes no call for an entry dated more than ${AI_NOTES_RECENT_DAYS} days back, and one at exactly that`, async () => {
    await updateProfileNotes(entryOn(shiftDaysISO(TODAY, -(AI_NOTES_RECENT_DAYS + 1))), 'en', NOW);
    expect(create).not.toHaveBeenCalled();
    await updateProfileNotes(entryOn(shiftDaysISO(TODAY, -AI_NOTES_RECENT_DAYS)), 'en', NOW);
    expect(create).toHaveBeenCalledTimes(1);
  });

  it('makes no call for a saved version with no text and no answer, and one for an answer alone', async () => {
    cursor = shiftDaysISO(cursor, 1);
    const blank = createEntry({
      entry_date: cursor,
      text: '   ',
      qa_pairs: [{ position: 0, question: 'Kitalalt kerdes?', answer: '  ' }],
    });
    await run(blank);
    expect(create).not.toHaveBeenCalled();

    cursor = shiftDaysISO(cursor, 1);
    const answerOnly = createEntry({
      entry_date: cursor,
      text: '',
      qa_pairs: [{ position: 0, question: 'Kitalalt kerdes?', answer: 'Kitalalt valasz.' }],
    });
    await run(answerOnly);
    expect(create).toHaveBeenCalledTimes(1);
  });

  it('makes no call for a deleted entry or one dated after today, and one for today', async () => {
    const deleted = nextEntry();
    softDeleteEntry(deleted.id);
    // As a replayed create returns it: the entry, with its deleted_at set.
    await run({ ...deleted, deleted_at: Date.now() });
    expect(create).not.toHaveBeenCalled();

    // Saved on TODAY, dated the day after (a date no other test of this file uses).
    const tomorrow = createEntry({ entry_date: shiftDaysISO(TODAY, 1), text: 'Kitalalt jovo.', kind: 'summary', period_start: TODAY });
    await updateProfileNotes(tomorrow, 'en', NOW);
    expect(create).not.toHaveBeenCalled();
    await updateProfileNotes(entryOn(TODAY), 'en', NOW);
    expect(create).toHaveBeenCalledTimes(1);
  });

  it('makes no call for an edit that changed neither the text nor an answer, and one when an answer changed', async () => {
    cursor = shiftDaysISO(cursor, 1);
    const first = createEntry({
      entry_date: cursor,
      text: 'Kitalalt nap.',
      mood_score: 3,
      qa_pairs: [{ position: 0, question: 'Kitalalt kerdes?', answer: 'Kitalalt valasz.' }],
    });
    await run(first);
    expect(create).toHaveBeenCalledTimes(1);

    const edit = (text: string, answer: string, mood_score: number) =>
      updateEntry(first.id, {
        text,
        mood_score,
        tag_ids: [],
        emotion_ids: [],
        qa_pairs: [{ position: 0, question: 'Kitalalt kerdes?', answer }],
      })!;
    // Only the mood changed, and the text only by its padding.
    await run(edit(' Kitalalt nap. ', 'Kitalalt valasz.', 5));
    expect(create).toHaveBeenCalledTimes(1);
    await run(edit('Kitalalt nap.', 'Masik kitalalt valasz.', 5));
    expect(create).toHaveBeenCalledTimes(2);
  });

  it('gives the call a deadline and no retry, logs a timeout by its name and goes on with the next save', async () => {
    // What the SDK throws when the request's signal fires.
    create.mockRejectedValueOnce(Object.assign(new Error('Request was aborted.'), { name: 'APIUserAbortError' }));
    const timeout = vi.spyOn(AbortSignal, 'timeout');
    await expect(run(nextEntry())).resolves.toBeUndefined();
    expect(timeout).toHaveBeenCalledWith(AI_NOTES_TIMEOUT_MS);
    const options = create.mock.calls[0][1];
    expect(options.maxRetries).toBe(0);
    expect(options.signal).toBeInstanceOf(AbortSignal);
    expect(console.error).toHaveBeenCalledWith('[ai/profile-notes]', 'APIUserAbortError');

    await run(nextEntry());
    expect(create).toHaveBeenCalledTimes(2);
    timeout.mockRestore();
  });

  it(`never writes again a note the user deleted, even one older than the last ${AI_NOTES_REJECTED_SHOWN}`, async () => {
    const texts = Array.from({ length: AI_NOTES_REJECTED_SHOWN + 1 }, (_, i) => `Kitalalt elutasitott jegyzet ${i}.`);
    create.mockResolvedValueOnce(reply(texts.map(add)));
    await run(nextEntry());
    // Deleted in order, so the first is the oldest and not in the prompt.
    for (const note of listLiveNotes()) userDeleteNote(note.id);

    create.mockResolvedValueOnce(reply([add(`  ${texts[0].toUpperCase()}  `), add('Kitalalt uj jegyzet.')]));
    await run(nextEntry());
    expect(sentUserMessage(1)).not.toContain(texts[0]);
    expect(listLiveNotes().map((n) => n.text)).toEqual(['Kitalalt uj jegyzet.']);
  });

  it('applies the ops with the logged call and the saved version, and logs the prompt with references', async () => {
    create.mockResolvedValue(reply([add('Szeret a kertben dolgozni.')]));
    const saved = nextEntry();
    await run(saved);

    const [note] = listLiveNotes();
    expect(note).toMatchObject({ kind: 'interest', text: 'Szeret a kertben dolgozni.' });
    const [event] = eventsOf(note.id);
    expect(event).toMatchObject({
      op: 'add',
      reason: 'Kitalalt indok.',
      entry_version_id: saved.version.id,
      ai_call_id: lastCallId(),
    });
    const [row] = db.select().from(aiCalls).orderBy(sql`rowid desc`).limit(1).all();
    expect(row).toMatchObject({ feature: 'profile-notes', outcome: 'ok' });
    expect(sentUserMessage()).toContain(`${saved.version.entry_date} — `);
    expect(sentUserMessage()).toContain('[JUST SAVED]');
    expect(row.user_text).toContain(refToken('ev', saved.version.id, 'text'));

    // The next run quotes the live note, and the log refers to its event.
    await run(nextEntry());
    expect(sentUserMessage(1)).toContain(`- [${note.id}] (interest) Szeret a kertben dolgozni.`);
    const [second] = db.select().from(aiCalls).orderBy(sql`rowid desc`).limit(1).all();
    expect(second.user_text).toContain(refToken('ne', event.id, 'text'));
  });

  it('runs two writers one after the other, the second seeing what the first wrote', async () => {
    let release!: () => void;
    create.mockImplementationOnce(
      () => new Promise((resolve) => (release = () => resolve(reply([add('Szeret hajnalban evezni.')])))),
    );
    const first = run(nextEntry());
    const second = run(nextEntry());
    await vi.waitFor(() => expect(create).toHaveBeenCalledTimes(1));
    // The second waits while the first's call is still open.
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(create).toHaveBeenCalledTimes(1);

    release();
    await Promise.all([first, second]);
    expect(create).toHaveBeenCalledTimes(2);
    expect(sentUserMessage(1)).toContain('(interest) Szeret hajnalban evezni.');
  });

  it('coalesces saves that arrive during a run: one waiting run, for the newest save', async () => {
    let release!: () => void;
    create.mockImplementationOnce(
      () => new Promise((resolve) => (release = () => resolve(reply([])))),
    );
    const first = run(nextEntry());
    await vi.waitFor(() => expect(create).toHaveBeenCalledTimes(1));
    const waiting = [nextEntry(), nextEntry(), nextEntry()];
    const runs = waiting.map(run);

    release();
    await Promise.all([first, ...runs]);
    expect(create).toHaveBeenCalledTimes(2);
    const last = waiting[2].version.entry_date;
    expect(sentUserMessage(1)).toContain(`### ${last} — same day [JUST SAVED]`);
    expect(sentUserMessage(1).match(/\[JUST SAVED\]/g)).toHaveLength(2); // the task line names it too
  });

  it('a save that would be skipped leaves the waiting recent save in place', async () => {
    let release!: () => void;
    create.mockImplementationOnce(
      () => new Promise((resolve) => (release = () => resolve(reply([])))),
    );
    const first = run(nextEntry());
    await vi.waitFor(() => expect(create).toHaveBeenCalledTimes(1));
    const recent = nextEntry();
    const waiting = run(recent);
    // Saved on the recent one's day, but dated long before it (a date no other
    // test of this file uses).
    const old = entryOn('2026-11-01');
    await updateProfileNotes(old, 'en', noonOf(recent.version.entry_date));

    release();
    await Promise.all([first, waiting]);
    expect(create).toHaveBeenCalledTimes(2);
    expect(sentUserMessage(1)).toContain(`### ${recent.version.entry_date} — same day [JUST SAVED]`);
  });

  it('refers to a rejected note by its user_delete event in the AI log', async () => {
    create.mockResolvedValueOnce(reply([add('Szeret hideg vizben uszni.')]));
    await run(nextEntry());
    const [note] = listLiveNotes();
    userDeleteNote(note.id);
    const deleted = eventsOf(note.id).at(-1)!;

    await run(nextEntry());
    expect(sentUserMessage(1)).toContain('- (interest) Szeret hideg vizben uszni.');
    const [row] = db.select().from(aiCalls).orderBy(sql`rowid desc`).limit(1).all();
    expect(row.user_text).toContain(refToken('ne', deleted.id, 'text'));
  });

  it('swallows a thrown call and logs only its name, and the next run still goes', async () => {
    class SecretError extends Error {
      name = 'SecretError';
    }
    create.mockRejectedValueOnce(new SecretError('Kitalalt titkos bejegyzes szovege'));
    await expect(run(nextEntry())).resolves.toBeUndefined();
    expect(console.error).toHaveBeenCalledWith('[ai/profile-notes]', 'SecretError');
    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain('titkos');

    await run(nextEntry());
    expect(create).toHaveBeenCalledTimes(2);
  });

  it('drops ops that do not hold against the live notes, and stores nothing for an invalid answer', async () => {
    create.mockResolvedValueOnce(reply([{ op: 'delete', id: 'nincs', kind: 'value', text: '', reason: 'r' }]));
    await run(nextEntry());
    expect(console.log).toHaveBeenCalledWith(
      JSON.stringify({ evt: 'ai-notes.run', proposed: 1, applied: 0, dropped: 1 }),
    );

    create.mockResolvedValueOnce({ ...reply([]), content: [{ type: 'text', text: 'not json' }] });
    await run(nextEntry());
    expect(console.error).toHaveBeenCalledWith('[ai/profile-notes]', 'validation_failed', 'end_turn');
    expect(listLiveNotes()).toEqual([]);

    // `proposed` counts what the model sent, before the AI_NOTES_MAX_OPS cut.
    const many = Array.from({ length: AI_NOTES_MAX_OPS + 2 }, () => ({
      op: 'delete', id: 'nincs', kind: 'value', text: '', reason: 'r',
    }));
    create.mockResolvedValueOnce(reply(many));
    await run(nextEntry());
    expect(console.log).toHaveBeenCalledWith(
      JSON.stringify({ evt: 'ai-notes.run', proposed: AI_NOTES_MAX_OPS + 2, applied: 0, dropped: AI_NOTES_MAX_OPS + 2 }),
    );
  });
});
