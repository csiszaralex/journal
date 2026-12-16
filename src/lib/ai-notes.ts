// The rules for a batch of note operations from the model: which ones are
// valid against the notes that are live now. Pure; the database write is in
// src/db/queries/ai-notes.ts.

import { AI_NOTE_MAX_LENGTH, type AiNoteKind } from './ai-notes-config';

export type LiveNote = { id: string; kind: AiNoteKind; text: string; lastEventId: string };

/** `reason` is null when the model gave none that could be kept (see toNoteOp
 *  in src/lib/ai/prompts/profile-notes.ts). */
export type NoteOp =
  | { op: 'add'; kind: AiNoteKind; text: string; reason: string | null }
  | { op: 'update'; id: string; text: string; reason: string | null }
  | { op: 'delete'; id: string; reason: string | null };

/** The valid operations of a batch, in their original order. */
export type PlannedOp = NoteOp;

function validText(text: string): boolean {
  return text.trim() !== '' && text.length <= AI_NOTE_MAX_LENGTH;
}

/** A note text as two texts are compared: trimmed, lowercase, every run of
 *  whitespace one space. */
export function normalizeNoteText(text: string): string {
  return text.trim().toLowerCase().replace(/\s+/g, ' ');
}

/**
 * Keeps the operations that hold against `live`, in order, and drops the rest:
 * an update or delete of an id that is not live, or that an earlier operation
 * of the batch already touched; an update that leaves the text unchanged; an
 * add or update with empty or over-long text (texts come out trimmed); an add
 * or update whose text, compared by normalizeNoteText, is the text of another
 * live note, of an earlier kept add or update, or of a note the user deleted
 * (`rejected`), so a deleted note can never be written again word for word.
 * Adds fit into `max - live.length + (valid deletes in the batch)`, so a
 * delete frees room wherever it stands in the batch; adds beyond that are
 * dropped, later ones first.
 */
export function planNoteOps(
  live: LiveNote[],
  ops: NoteOp[],
  max: number,
  rejected: readonly string[] = [],
): PlannedOp[] {
  const byId = new Map(live.map((note) => [note.id, note]));
  const banned = new Set(rejected.map(normalizeNoteText));
  // Texts written so far: the live notes' (by id, so an update may restate its
  // own note's text in another case or spacing) and the kept ops'.
  const liveTexts = live.map((note) => ({ id: note.id, text: normalizeNoteText(note.text) }));
  const keptTexts = new Set<string>();
  const repeats = (text: string, ownId: string | null) => {
    const norm = normalizeNoteText(text);
    return (
      banned.has(norm) || keptTexts.has(norm) || liveTexts.some((n) => n.id !== ownId && n.text === norm)
    );
  };
  const touched = new Set<string>();
  const kept: PlannedOp[] = [];
  let deletes = 0;

  for (const raw of ops) {
    // Stored trimmed, so the checks run on the trimmed text too.
    const op = raw.op === 'delete' ? raw : { ...raw, text: raw.text.trim() };
    if (op.op === 'add') {
      if (validText(op.text) && !repeats(op.text, null)) {
        keptTexts.add(normalizeNoteText(op.text));
        kept.push(op);
      }
      continue;
    }
    const note = byId.get(op.id);
    if (!note || touched.has(op.id)) continue;
    if (op.op === 'update') {
      if (!validText(op.text) || op.text === note.text || repeats(op.text, op.id)) continue;
      keptTexts.add(normalizeNoteText(op.text));
    }
    touched.add(op.id);
    if (op.op === 'delete') deletes += 1;
    kept.push(op);
  }

  let room = Math.max(0, max - live.length + deletes);
  return kept.filter((op) => {
    if (op.op !== 'add') return true;
    if (room === 0) return false;
    room -= 1;
    return true;
  });
}
