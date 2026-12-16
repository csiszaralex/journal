import { createId } from '@paralleldrive/cuid2';
import { and, asc, desc, eq, sql } from 'drizzle-orm';
import type { LiveNote, PlannedOp } from '@/lib/ai-notes';
import type { AiNoteKind } from '@/lib/ai-notes-config';
import { db, type Tx } from '../client';
import { aiProfileNoteEvents, aiProfileNotes, entries, entryVersions } from '../schema';
import { addProfileFact, type ProfileFact } from './profile';

export type AiNoteEvent = typeof aiProfileNoteEvents.$inferSelect;
type EventOp = AiNoteEvent['op'];

// The event log is append-only: this module only ever inserts into it.
function logEvent(
  tx: Tx,
  event: {
    noteId: string;
    op: EventOp;
    text: string;
    reason?: string | null;
    entryVersionId?: string | null;
    aiCallId?: string | null;
    at: number;
  },
): string {
  const id = createId();
  tx.insert(aiProfileNoteEvents)
    .values({
      id,
      note_id: event.noteId,
      op: event.op,
      text: event.text,
      reason: event.reason ?? null,
      entry_version_id: event.entryVersionId ?? null,
      ai_call_id: event.aiCallId ?? null,
      at: event.at,
    })
    .run();
  return id;
}

/** The notes that are live, oldest first, each with its latest event's id. */
export function listLiveNotes(): LiveNote[] {
  const notes = db
    .select()
    .from(aiProfileNotes)
    .where(eq(aiProfileNotes.status, 'live'))
    .orderBy(asc(aiProfileNotes.created_at), asc(sql`rowid`))
    .all();
  return notes.map((note) => {
    const last = db
      .select({ id: aiProfileNoteEvents.id })
      .from(aiProfileNoteEvents)
      .where(eq(aiProfileNoteEvents.note_id, note.id))
      .orderBy(desc(aiProfileNoteEvents.at), desc(sql`rowid`))
      .limit(1)
      .get();
    if (!last) throw new Error('An AI note has no events');
    return { id: note.id, kind: note.kind, text: note.text, lastEventId: last.id };
  });
}

export type RejectedNote = { id: string; kind: AiNoteKind; text: string; at: number; eventId: string };

/** The notes the user deleted (their last event is `user_delete`), newest
 *  first, each with that event's id. */
export function listRecentlyRejected(limit: number): RejectedNote[] {
  return db
    .select({
      id: aiProfileNotes.id,
      kind: aiProfileNotes.kind,
      text: aiProfileNoteEvents.text,
      at: aiProfileNoteEvents.at,
      eventId: aiProfileNoteEvents.id,
    })
    .from(aiProfileNoteEvents)
    .innerJoin(aiProfileNotes, eq(aiProfileNotes.id, aiProfileNoteEvents.note_id))
    .where(and(eq(aiProfileNoteEvents.op, 'user_delete'), eq(aiProfileNotes.status, 'deleted')))
    .orderBy(desc(aiProfileNoteEvents.at), desc(sql`${aiProfileNoteEvents}.rowid`))
    .limit(limit)
    .all();
}

/** The text of every note the user deleted (each `user_delete` event's), in
 *  no particular order. The writer drops any op that would write one again. */
export function listRejectedTexts(): string[] {
  return db
    .select({ text: aiProfileNoteEvents.text })
    .from(aiProfileNoteEvents)
    .where(eq(aiProfileNoteEvents.op, 'user_delete'))
    .all()
    .map((row) => row.text);
}

export type NoteEventView = {
  id: string;
  op: EventOp;
  text: string;
  reason: string | null;
  at: number;
  /** The entry the event came from; null for events with no entry version
   *  (the user's own delete and move). `deleted` is true for a soft-deleted entry. */
  source: { entryId: string; entryDate: string; deleted: boolean } | null;
};

export type NoteView = {
  id: string;
  kind: AiNoteKind;
  /** The text the note had last: a deleted or moved note keeps its final one. */
  text: string;
  status: (typeof aiProfileNotes.$inferSelect)['status'];
  createdAt: number;
  updatedAt: number;
  /** Newest first. */
  events: NoteEventView[];
};

/**
 * Every note with its events newest first and the entry each event came from:
 * `live`, oldest first, and `earlier`, the ones deleted (by the AI or the
 * user) or moved to the facts, the most recently ended first. Two queries in
 * all, however many notes or events.
 */
export function listNotesWithEvents(): { live: NoteView[]; earlier: NoteView[] } {
  const notes = db
    .select()
    .from(aiProfileNotes)
    .orderBy(asc(aiProfileNotes.created_at), asc(sql`rowid`))
    .all();
  if (notes.length === 0) return { live: [], earlier: [] };
  // Every event belongs to a note, so this is every note's history.
  const rows = db
    .select({
      noteId: aiProfileNoteEvents.note_id,
      id: aiProfileNoteEvents.id,
      op: aiProfileNoteEvents.op,
      text: aiProfileNoteEvents.text,
      reason: aiProfileNoteEvents.reason,
      at: aiProfileNoteEvents.at,
      entryId: entries.id,
      entryDate: entryVersions.entry_date,
      entryDeletedAt: entries.deleted_at,
    })
    .from(aiProfileNoteEvents)
    .leftJoin(entryVersions, eq(entryVersions.id, aiProfileNoteEvents.entry_version_id))
    .leftJoin(entries, eq(entries.id, entryVersions.entry_id))
    .orderBy(desc(aiProfileNoteEvents.at), desc(sql`${aiProfileNoteEvents}.rowid`))
    .all();
  const byNote = new Map<string, NoteEventView[]>();
  for (const row of rows) {
    const list = byNote.get(row.noteId) ?? [];
    list.push({
      id: row.id,
      op: row.op,
      text: row.text,
      reason: row.reason,
      at: row.at,
      source:
        row.entryId && row.entryDate
          ? { entryId: row.entryId, entryDate: row.entryDate, deleted: row.entryDeletedAt !== null }
          : null,
    });
    byNote.set(row.noteId, list);
  }
  const views: NoteView[] = notes.map((n) => ({
    id: n.id,
    kind: n.kind,
    text: n.text,
    status: n.status,
    createdAt: n.created_at,
    updatedAt: n.updated_at,
    events: byNote.get(n.id) ?? [],
  }));
  return {
    live: views.filter((n) => n.status === 'live'),
    // A note's updated_at is when it ended; the stable sort keeps the newer
    // note first on a tie, reversed from the creation order.
    earlier: views
      .filter((n) => n.status !== 'live')
      .reverse()
      .sort((x, y) => y.updatedAt - x.updatedAt),
  };
}

/**
 * Writes a planned batch (see planNoteOps) in one transaction: one event per
 * operation, carrying the entry version and AI call that caused it. Ids come
 * from the plan's validation, so an op naming a note that is not live throws
 * and the whole batch rolls back.
 */
export function applyNoteOps(
  planned: PlannedOp[],
  ctx: { entryVersionId: string | null; aiCallId: string | null; now: number },
): void {
  if (planned.length === 0) return;
  db.transaction((tx) => {
    const base = { entryVersionId: ctx.entryVersionId, aiCallId: ctx.aiCallId, at: ctx.now };
    for (const op of planned) {
      if (op.op === 'add') {
        const noteId = createId();
        tx.insert(aiProfileNotes)
          .values({ id: noteId, kind: op.kind, text: op.text, status: 'live', created_at: ctx.now, updated_at: ctx.now })
          .run();
        logEvent(tx, { ...base, noteId, op: 'add', text: op.text, reason: op.reason });
        continue;
      }
      const note = liveNote(tx, op.id);
      if (op.op === 'update') {
        tx.update(aiProfileNotes).set({ text: op.text, updated_at: ctx.now }).where(eq(aiProfileNotes.id, op.id)).run();
        logEvent(tx, { ...base, noteId: op.id, op: 'update', text: op.text, reason: op.reason });
      } else {
        tx.update(aiProfileNotes).set({ status: 'deleted', updated_at: ctx.now }).where(eq(aiProfileNotes.id, op.id)).run();
        logEvent(tx, { ...base, noteId: op.id, op: 'delete', text: note.text, reason: op.reason });
      }
    }
  });
}

function liveNote(tx: Tx, id: string) {
  const note = tx.select().from(aiProfileNotes).where(eq(aiProfileNotes.id, id)).get();
  if (!note || note.status !== 'live') throw new Error('The AI note is not live');
  return note;
}

/** The user deletes a live note; it never comes back. Throws if it is not live. */
export function userDeleteNote(id: string, now: number = Date.now()): void {
  db.transaction((tx) => {
    const note = liveNote(tx, id);
    tx.update(aiProfileNotes).set({ status: 'deleted', updated_at: now }).where(eq(aiProfileNotes.id, id)).run();
    logEvent(tx, { noteId: id, op: 'user_delete', text: note.text, at: now });
  });
}

/**
 * Moves a live note into the user's own facts: adds the fact, marks the note
 * `moved` and logs a `move` event, all in one transaction (addProfileFact's
 * own transaction nests as a savepoint). Throws for an `asking` note, which
 * cannot become a fact, and for a note that is not live. Returns the fact.
 */
export function moveNoteToFacts(id: string, now: number = Date.now()): ProfileFact {
  return db.transaction((tx) => {
    const note = liveNote(tx, id);
    if (note.kind === 'asking') throw new Error('An asking note cannot be moved to facts');
    const fact = addProfileFact(note.text, now);
    tx.update(aiProfileNotes).set({ status: 'moved', updated_at: now }).where(eq(aiProfileNotes.id, id)).run();
    logEvent(tx, { noteId: id, op: 'move', text: note.text, at: now });
    return fact;
  });
}
