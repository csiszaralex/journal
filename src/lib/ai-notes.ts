// The rules for a batch of note operations from the model: which ones are
// valid against the notes that are live now. Pure; the database write is in
// src/db/queries/ai-notes.ts.

import { AI_NOTE_MAX_LENGTH, type AiNoteKind } from './ai-notes-config';

export type LiveNote = { id: string; kind: AiNoteKind; text: string; lastEventId: string };

export type NoteOp =
  | { op: 'add'; kind: AiNoteKind; text: string; reason: string }
  | { op: 'update'; id: string; text: string; reason: string }
  | { op: 'delete'; id: string; reason: string };

/** The valid operations of a batch, in their original order. */
export type PlannedOp = NoteOp;

function validText(text: string): boolean {
  return text.trim() !== '' && text.length <= AI_NOTE_MAX_LENGTH;
}

/**
 * Keeps the operations that hold against `live`, in order, and drops the rest:
 * an update or delete of an id that is not live, or that an earlier operation
 * of the batch already touched; an update that leaves the text unchanged; an
 * add or update with empty or over-long text (texts come out trimmed). Adds fit into
 * `max - live.length + (valid deletes in the batch)`, so a delete frees room
 * wherever it stands in the batch; adds beyond that are dropped, later ones
 * first.
 */
export function planNoteOps(live: LiveNote[], ops: NoteOp[], max: number): PlannedOp[] {
  const byId = new Map(live.map((note) => [note.id, note]));
  const touched = new Set<string>();
  const kept: PlannedOp[] = [];
  let deletes = 0;

  for (const raw of ops) {
    // Stored trimmed, so the checks run on the trimmed text too.
    const op = raw.op === 'delete' ? raw : { ...raw, text: raw.text.trim() };
    if (op.op === 'add') {
      if (validText(op.text)) kept.push(op);
      continue;
    }
    const note = byId.get(op.id);
    if (!note || touched.has(op.id)) continue;
    if (op.op === 'update' && (!validText(op.text) || op.text === note.text)) continue;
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
