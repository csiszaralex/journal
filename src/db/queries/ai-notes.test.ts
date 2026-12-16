import { beforeEach, describe, expect, it, vi } from 'vitest';
import { asc, eq, sql } from 'drizzle-orm';
import { refToken } from '@/lib/ai-log/placeholders';
import { db } from '../client';
import { aiProfileNoteEvents, aiProfileNotes, appSettings, profileVersions, userProfileFacts } from '../schema';
import { createEntry, softDeleteEntry } from './entries';
import { recordAiCall, resolvePromptRef } from './ai-calls';
import {
  applyNoteOps,
  listLiveNotes,
  listNotesWithEvents,
  listRecentlyRejected,
  listRejectedTexts,
  moveNoteToFacts,
  userDeleteNote,
} from './ai-notes';
import { listProfileFacts } from './profile';

// When set, createId returns it instead of a fresh id: lets a test collide with
// an existing id to make an insert fail.
let forcedId: string | null = null;
vi.mock('@paralleldrive/cuid2', async (importOriginal) => {
  const original = await importOriginal<typeof import('@paralleldrive/cuid2')>();
  return { ...original, createId: () => forcedId ?? original.createId() };
});

const ctx = { entryVersionId: null, aiCallId: null, now: 1_800_000_000_000 };

beforeEach(() => {
  db.delete(aiProfileNoteEvents).run();
  db.delete(aiProfileNotes).run();
  db.delete(profileVersions).run();
  db.delete(userProfileFacts).run();
  db.delete(appSettings).run();
});

/** A note's events, oldest first, as stored. */
function eventsOf(noteId: string) {
  return db
    .select()
    .from(aiProfileNoteEvents)
    .where(eq(aiProfileNoteEvents.note_id, noteId))
    .orderBy(asc(aiProfileNoteEvents.at), asc(sql`rowid`))
    .all();
}

function addNotes(...notes: { kind?: 'value' | 'asking'; text: string }[]) {
  applyNoteOps(
    notes.map((n) => ({ op: 'add' as const, kind: n.kind ?? 'value', text: n.text, reason: 'why' })),
    ctx,
  );
  return listLiveNotes();
}

describe('applyNoteOps', () => {
  it('writes one event per op with the ctx ids, and the notes follow', () => {
    const [a, b] = addNotes({ text: 'likes tea' }, { text: 'runs' });
    applyNoteOps(
      [
        { op: 'update', id: a.id, text: 'likes green tea', reason: 'more precise' },
        { op: 'delete', id: b.id, reason: 'outdated' },
        { op: 'add', kind: 'interest', text: 'chess', reason: 'new' },
      ],
      { entryVersionId: null, aiCallId: null, now: ctx.now + 5 },
    );
    expect(listLiveNotes().map((n) => [n.kind, n.text])).toEqual([
      ['value', 'likes green tea'],
      ['interest', 'chess'],
    ]);
    expect(eventsOf(a.id).map((e) => [e.op, e.text, e.reason])).toEqual([
      ['add', 'likes tea', 'why'],
      ['update', 'likes green tea', 'more precise'],
    ]);
    expect(eventsOf(b.id).map((e) => [e.op, e.text])).toEqual([
      ['add', 'runs'],
      ['delete', 'runs'],
    ]);
    expect(db.select().from(aiProfileNoteEvents).all()).toHaveLength(5);
  });

  it('stores the ai call id on every event of the batch, and refuses an unknown one', () => {
    const callId = recordAiCall({
      started_at: ctx.now,
      duration_ms: 1,
      provider: 'anthropic',
      model: 'claude-opus-5-5',
      feature: 'questions',
      outcome: 'ok',
      system: null,
      user_text: null,
      placeholders: false,
      user_text_sha256: null,
      response_text: null,
      stop_reason: null,
      input_tokens: null,
      output_tokens: null,
      cache_read_tokens: null,
      cache_write_tokens: null,
      thinking_tokens: null,
      audio_ms: null,
      audio_bytes: null,
      cost_usd: null,
      credits: null,
      meta: null,
    });
    applyNoteOps(
      [
        { op: 'add', kind: 'value', text: 'x', reason: 'r' },
        { op: 'add', kind: 'value', text: 'y', reason: 'r' },
      ],
      { ...ctx, aiCallId: callId },
    );
    expect(db.select().from(aiProfileNoteEvents).all().map((e) => e.ai_call_id)).toEqual([callId, callId]);
    expect(() =>
      applyNoteOps([{ op: 'add', kind: 'value', text: 'z', reason: 'r' }], { ...ctx, aiCallId: 'missing-call' }),
    ).toThrow();
    expect(db.select().from(aiProfileNotes).all()).toHaveLength(2);
  });

  it('stores the entry version id on every event of the batch', () => {
    const versionId = createEntry({ entry_date: '2026-12-01', text: 'A quiet day.', qa_pairs: [] }).version.id;
    applyNoteOps([{ op: 'add', kind: 'value', text: 'x', reason: 'r' }], { ...ctx, entryVersionId: versionId });
    const [note] = listLiveNotes();
    applyNoteOps([{ op: 'update', id: note.id, text: 'y', reason: 'r' }], { ...ctx, entryVersionId: versionId });
    expect(eventsOf(note.id).map((e) => e.entry_version_id)).toEqual([versionId, versionId]);
  });

  it('rolls the whole batch back when an op names a note that is not live', () => {
    const [a] = addNotes({ text: 'one' });
    expect(() =>
      applyNoteOps(
        [
          { op: 'update', id: a.id, text: 'two', reason: 'r' },
          { op: 'delete', id: 'nope', reason: 'r' },
        ],
        ctx,
      ),
    ).toThrow();
    expect(listLiveNotes().map((n) => n.text)).toEqual(['one']);
    expect(eventsOf(a.id)).toHaveLength(1);
  });

  it('exposes the latest event id of each live note', () => {
    const [a] = addNotes({ text: 'one' });
    applyNoteOps([{ op: 'update', id: a.id, text: 'two', reason: 'r' }], { ...ctx, now: ctx.now + 1 });
    const events = eventsOf(a.id);
    expect(listLiveNotes()[0].lastEventId).toBe(events[1].id);
  });

  it('never changes an existing event row: the log only grows', () => {
    const [a, b] = addNotes({ text: 'one' }, { text: 'two' });
    const before = db.select().from(aiProfileNoteEvents).all();
    applyNoteOps([{ op: 'update', id: a.id, text: 'uno', reason: 'r' }], { ...ctx, now: ctx.now + 1 });
    userDeleteNote(b.id, ctx.now + 2);
    const after = db.select().from(aiProfileNoteEvents).all();
    expect(after.length).toBe(before.length + 2);
    for (const row of before) expect(after).toContainEqual(row);
  });
});

describe('userDeleteNote', () => {
  it('lists the deleted note first among the rejected, newest first', () => {
    const [a, b] = addNotes({ text: 'one' }, { text: 'two' });
    userDeleteNote(a.id, ctx.now + 1);
    userDeleteNote(b.id, ctx.now + 2);
    expect(listRecentlyRejected(5).map((n) => [n.id, n.text])).toEqual([
      [b.id, 'two'],
      [a.id, 'one'],
    ]);
    expect(listRecentlyRejected(1)).toHaveLength(1);
    expect(listLiveNotes()).toEqual([]);
    expect(eventsOf(a.id).at(-1)).toMatchObject({ op: 'user_delete', text: 'one' });
    // The rejected note carries its user_delete event, for the AI log's `ne` ref.
    expect(listRecentlyRejected(5)[1].eventId).toBe(eventsOf(a.id).at(-1)!.id);
  });

  it('does not list an AI-deleted note as rejected', () => {
    const [a] = addNotes({ text: 'one' });
    applyNoteOps([{ op: 'delete', id: a.id, reason: 'r' }], ctx);
    expect(listRecentlyRejected(5)).toEqual([]);
    expect(listRejectedTexts()).toEqual([]);
  });

  it('gives the text of every note the user deleted, beyond any limit, and no other', () => {
    const notes = addNotes({ text: 'one' }, { text: 'two' }, { text: 'three' }, { text: 'kept' }, { text: 'moved' });
    notes.slice(0, 3).forEach((n, i) => userDeleteNote(n.id, ctx.now + i));
    moveNoteToFacts(notes[4].id);
    expect(listRejectedTexts().sort()).toEqual(['one', 'three', 'two']);
  });

  it('throws for a note that is not live, and never revives it', () => {
    const [a] = addNotes({ text: 'one' });
    userDeleteNote(a.id);
    expect(() => userDeleteNote(a.id)).toThrow();
    expect(() => userDeleteNote('missing')).toThrow();
    expect(() => applyNoteOps([{ op: 'update', id: a.id, text: 'back', reason: 'r' }], ctx)).toThrow();
    expect(listLiveNotes()).toEqual([]);
  });
});

describe('moveNoteToFacts', () => {
  it('creates the fact, marks the note moved and logs a move event', () => {
    const [a] = addNotes({ text: 'works at night' });
    const fact = moveNoteToFacts(a.id, ctx.now + 1);
    expect(fact.text).toBe('works at night');
    expect(listProfileFacts().map((f) => f.text)).toEqual(['works at night']);
    expect(listLiveNotes()).toEqual([]);
    expect(eventsOf(a.id).at(-1)).toMatchObject({ op: 'move', text: 'works at night' });
    expect(listRecentlyRejected(5)).toEqual([]);
    expect(() => moveNoteToFacts(a.id)).toThrow();
  });

  it('refuses an asking note and changes nothing', () => {
    const [a] = addNotes({ kind: 'asking', text: 'what drives you?' });
    expect(() => moveNoteToFacts(a.id)).toThrow(/asking/);
    expect(listProfileFacts()).toEqual([]);
    expect(listLiveNotes()).toHaveLength(1);
  });

  it('rolls back the fact when the move fails after it was inserted', () => {
    const [a] = addNotes({ text: 'one' });
    // The move's event insert reuses an existing event id, so it fails after
    // addProfileFact has already written the fact.
    forcedId = eventsOf(a.id)[0].id;
    expect(() => moveNoteToFacts(a.id)).toThrow();
    forcedId = null;
    expect(listProfileFacts()).toEqual([]);
    expect(db.select().from(profileVersions).all()).toEqual([]);
    expect(listLiveNotes()).toHaveLength(1);
    expect(eventsOf(a.id)).toHaveLength(1);
  });
});

describe('resolvePromptRef for a note event', () => {
  it('resolves an ne token to the event text and the note kind', () => {
    const [a] = addNotes({ text: 'likes long walks along rivers' });
    const eventId = eventsOf(a.id)[0].id;
    expect(resolvePromptRef(refToken('ne', eventId, 'text'))).toEqual({
      text: 'likes long walks along rivers',
      source: { kind: 'note', noteKind: 'value', at: ctx.now },
    });
    expect(resolvePromptRef(refToken('ne', 'missing', 'text'))).toBeNull();
    expect(resolvePromptRef(refToken('ne', eventId, 'reason'))).toBeNull();
  });
});

describe('listNotesWithEvents', () => {
  it('returns live notes with their events newest first and the source entry', () => {
    const entry = createEntry({ entry_date: '2026-11-20', text: 'A quiet day.', qa_pairs: [] });
    const gone = createEntry({ entry_date: '2026-11-21', text: 'Another day.', qa_pairs: [] });
    applyNoteOps([{ op: 'add', kind: 'value', text: 'likes tea', reason: 'r1' }], { ...ctx, entryVersionId: entry.version.id });
    const [a] = listLiveNotes();
    applyNoteOps([{ op: 'update', id: a.id, text: 'likes green tea', reason: 'r2' }], {
      ...ctx,
      entryVersionId: gone.version.id,
      now: ctx.now + 1,
    });
    softDeleteEntry(gone.id);
    addNotes({ text: 'second' });
    applyNoteOps([{ op: 'delete', id: listLiveNotes()[1].id, reason: 'r' }], { ...ctx, now: ctx.now + 2 });

    const views = listNotesWithEvents().live;
    expect(views).toHaveLength(1);
    expect(views[0]).toMatchObject({ id: a.id, text: 'likes green tea', createdAt: ctx.now, updatedAt: ctx.now + 1 });
    expect(views[0].events.map((e) => e.op)).toEqual(['update', 'add']);
    expect(views[0].events[0].source).toEqual({ entryId: gone.id, entryDate: '2026-11-21', deleted: true });
    expect(views[0].events[1].source).toEqual({ entryId: entry.id, entryDate: '2026-11-20', deleted: false });
  });

  it('gives an event without an entry version no source, and no notes gives empty lists', () => {
    expect(listNotesWithEvents()).toEqual({ live: [], earlier: [] });
    const [a] = addNotes({ text: 'x' });
    userDeleteNote(addNotes({ text: 'y' })[1].id);
    expect(listNotesWithEvents().live[0].events[0]).toMatchObject({ op: 'add', source: null });
    expect(listNotesWithEvents().live.map((n) => n.id)).toEqual([a.id]);
  });

  it('lists the deleted and moved notes as earlier, the most recently ended first, with their full history', () => {
    const [a, b, c] = addNotes({ text: 'one' }, { text: 'two' }, { text: 'three' });
    applyNoteOps([{ op: 'update', id: a.id, text: 'one, refined', reason: 'r' }], { ...ctx, now: ctx.now + 1 });
    applyNoteOps([{ op: 'delete', id: a.id, reason: 'gone' }], { ...ctx, now: ctx.now + 2 });
    userDeleteNote(b.id, ctx.now + 4);
    moveNoteToFacts(c.id, ctx.now + 3);

    const { live, earlier } = listNotesWithEvents();
    expect(live).toEqual([]);
    expect(earlier.map((n) => [n.id, n.status, n.text])).toEqual([
      [b.id, 'deleted', 'two'],
      [c.id, 'moved', 'three'],
      [a.id, 'deleted', 'one, refined'],
    ]);
    expect(earlier[2].events.map((e) => [e.op, e.text, e.reason])).toEqual([
      ['delete', 'one, refined', 'gone'],
      ['update', 'one, refined', 'r'],
      ['add', 'one', 'why'],
    ]);
    expect(earlier[0].events[0]).toMatchObject({ op: 'user_delete', source: null });
    expect(earlier[1].events[0]).toMatchObject({ op: 'move', source: null });
  });
});
