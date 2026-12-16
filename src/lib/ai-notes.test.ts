import { describe, expect, it } from 'vitest';
import { planNoteOps, type LiveNote, type NoteOp } from './ai-notes';
import { AI_NOTE_MAX_LENGTH } from './ai-notes-config';

const note = (id: string, text = `text ${id}`): LiveNote => ({ id, kind: 'value', text, lastEventId: `e-${id}` });
const add = (text: string): NoteOp => ({ op: 'add', kind: 'interest', text, reason: 'r' });
const upd = (id: string, text: string): NoteOp => ({ op: 'update', id, text, reason: 'r' });
const del = (id: string): NoteOp => ({ op: 'delete', id, reason: 'r' });

describe('planNoteOps', () => {
  it('keeps valid operations in order', () => {
    const ops = [add('new'), upd('a', 'changed'), del('b')];
    expect(planNoteOps([note('a'), note('b')], ops, 10)).toEqual(ops);
  });

  it('drops an update or delete of an unknown id', () => {
    expect(planNoteOps([note('a')], [upd('zz', 'x'), del('zz')], 10)).toEqual([]);
  });

  it('drops an update that leaves the text unchanged', () => {
    expect(planNoteOps([note('a', 'same')], [upd('a', 'same'), upd('a', ' same ')], 10)).toEqual([]);
  });

  it('drops empty and over-long text, and stores text trimmed', () => {
    const long = 'x'.repeat(AI_NOTE_MAX_LENGTH + 1);
    const ok = 'x'.repeat(AI_NOTE_MAX_LENGTH);
    expect(planNoteOps([note('a')], [add('  '), add(long), upd('a', ''), upd('a', long)], 10)).toEqual([]);
    expect(planNoteOps([], [add(`  ${ok}  `)], 10)).toEqual([add(ok)]);
  });

  it('keeps only the first of two operations on the same id', () => {
    expect(planNoteOps([note('a')], [upd('a', 'one'), del('a'), upd('a', 'two')], 10)).toEqual([upd('a', 'one')]);
    // A dropped first op does not claim the id.
    expect(planNoteOps([note('a', 'same')], [upd('a', 'same'), del('a')], 10)).toEqual([del('a')]);
  });

  it('drops adds beyond the room, in order', () => {
    expect(planNoteOps([note('a'), note('b')], [add('1'), add('2'), add('3')], 3)).toEqual([add('1')]);
  });

  it('lets a delete free room wherever it stands in the batch', () => {
    const live = [note('a'), note('b')];
    expect(planNoteOps(live, [add('1'), add('2'), del('a')], 2)).toEqual([add('1'), del('a')]);
  });

  it('does not count a dropped delete as room', () => {
    expect(planNoteOps([note('a')], [add('1'), del('zz')], 1)).toEqual([]);
  });

  it('drops an add or update that repeats a live note or an earlier kept op, compared normalized', () => {
    const live = [note('a', 'Likes tea'), note('b', 'Runs')];
    expect(
      planNoteOps(
        live,
        [add(' likes   TEA '), upd('b', 'likes tea'), add('Chess'), add('chess'), upd('b', 'CHESS'), upd('a', 'LIKES tea')],
        10,
      ),
    ).toEqual([add('Chess'), upd('a', 'LIKES tea')]);
  });

  it('drops an add or update that repeats a note the user deleted', () => {
    const rejected = ['Is  lonely', 'Works nights'];
    expect(planNoteOps([note('a')], [add('is lonely'), upd('a', ' WORKS NIGHTS'), add('Gardens')], 10, rejected)).toEqual([
      add('Gardens'),
    ]);
  });
});
