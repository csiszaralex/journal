import { describe, expect, it } from 'vitest';
import { outputSchema } from '@/lib/ai/ask';
import {
  AI_NOTE_KINDS,
  AI_NOTE_REASON_MAX_LENGTH,
  AI_NOTES_MAX,
  AI_NOTES_MAX_OPS,
  AI_NOTES_PRESSURE_AT,
} from '@/lib/ai-notes-config';
import { profileNotesRequest, type ProfileNotesInput } from './profile-notes';

const saved = {
  entry_date: '2026-12-14',
  kind: 'daily' as const,
  period_start: null,
  text: 'Kitalalt nap a kertben.',
  tagNames: [],
  emotionNames: [],
  qaPairs: [],
};

const input: ProfileNotesInput = {
  today: '2026-12-15',
  bio: '',
  profileQa: [],
  profileFacts: [],
  liveNotes: [],
  rejectedNotes: [],
  entries: [
    { ...saved, entry_date: '2026-12-12', text: 'Kitalalt korabbi nap.', justSaved: false },
    { ...saved, justSaved: true },
  ],
};

function notes(count: number) {
  return Array.from({ length: count }, (_, i) => ({ id: `n${i}`, kind: 'value' as const, text: `Note ${i}` }));
}

const PRESSURE = 'Before adding, delete notes that are no longer current or merge overlapping ones.';
const FULL = 'The list is full: you may not add, only update or delete.';

describe('profileNotesRequest', () => {
  it('names every kind in the system prompt, in both languages', () => {
    for (const locale of ['en', 'hu'] as const) {
      const { system } = profileNotesRequest(locale, input);
      for (const kind of AI_NOTE_KINDS) expect(system).toContain(`- ${kind}: `);
    }
    expect(profileNotesRequest('hu', input).system).toContain('Jelenleg nem dolgozik');
    expect(profileNotesRequest('en', input).system).toContain('Currently not working');
    expect(profileNotesRequest('hu', input).system).toContain('never with a dash (– or —) inside a sentence');
  });

  it('lists the live and rejected notes, the own part and marks the saved entry', () => {
    const { user } = profileNotesRequest('en', {
      ...input,
      bio: 'Kitalalt bemutatkozas.',
      profileFacts: [{ text: 'Has two invented cats.' }],
      profileQa: [
        { question: 'Where?', answer: 'Somewhere.' },
        { question: 'Unanswered?', answer: null },
      ],
      liveNotes: [{ id: 'abc', kind: 'situation', text: 'Currently between jobs' }],
      rejectedNotes: [{ kind: 'interest', text: 'Likes cold showers' }],
    });
    expect(user).toContain('Bio: "Kitalalt bemutatkozas."');
    expect(user).toContain('- Has two invented cats.');
    expect(user).toContain('- Q: Where? / A: Somewhere.');
    expect(user).not.toContain('Unanswered?');
    expect(user).toContain('- [abc] (situation) Currently between jobs');
    expect(user).toContain('- (interest) Likes cold showers');
    expect(user).toContain('### 2026-12-14 — yesterday [JUST SAVED] (tags: none | emotions: none)');
    expect(user).toContain('### 2026-12-12 — 3 days ago (tags: none | emotions: none)');
    expect(user.indexOf('2026-12-12')).toBeLessThan(user.indexOf('2026-12-14 —'));
  });

  it('adds the pressure line from AI_NOTES_PRESSURE_AT and the full line only at AI_NOTES_MAX', () => {
    const user = (count: number) => profileNotesRequest('en', { ...input, liveNotes: notes(count) }).user;
    expect(user(AI_NOTES_PRESSURE_AT - 1)).not.toContain(PRESSURE);
    expect(user(AI_NOTES_PRESSURE_AT)).toContain(`Notes: ${AI_NOTES_PRESSURE_AT} of ${AI_NOTES_MAX}. ${PRESSURE}`);
    expect(user(AI_NOTES_MAX - 1)).not.toContain(FULL);
    expect(user(AI_NOTES_MAX)).toContain(`Notes: ${AI_NOTES_MAX} of ${AI_NOTES_MAX}. ${PRESSURE}`);
    expect(user(AI_NOTES_MAX)).toContain(FULL);
  });

  it('maps the slots to note operations, ignoring the fields an op does not use', () => {
    const { output } = profileNotesRequest('en', input);
    const parsed = output.parse({
      ops: [
        { op: 'add', id: 'ignored', kind: 'interest', text: 'Likes rowing', reason: ' Said twice. ' },
        { op: 'update', id: 'n1', kind: 'asking', text: 'Refined', reason: 'Clearer.' },
        { op: 'delete', id: 'n2', kind: 'value', text: 'ignored', reason: 'Outdated.' },
      ],
    });
    expect(parsed.ops.kept).toEqual([
      { op: 'add', kind: 'interest', text: 'Likes rowing', reason: 'Said twice.' },
      { op: 'update', id: 'n1', text: 'Refined', reason: 'Clearer.' },
      { op: 'delete', id: 'n2', reason: 'Outdated.' },
    ]);
  });

  it(`stores no reason for an empty one or one over ${AI_NOTE_REASON_MAX_LENGTH} characters, and keeps the op`, () => {
    const { output } = profileNotesRequest('en', input);
    const del = (reason: string) => ({ op: 'delete', id: 'n1', kind: 'value', text: '', reason });
    const fits = 'x'.repeat(AI_NOTE_REASON_MAX_LENGTH);
    const parsed = output.parse({ ops: [del('   '), del(`${fits}x`), del(` ${fits} `)] });
    expect(parsed.ops.kept.map((op) => op.reason)).toEqual([null, null, fits]);
  });

  it(`keeps at most ${AI_NOTES_MAX_OPS} operations and accepts an empty list`, () => {
    const { output } = profileNotesRequest('en', input);
    const op = { op: 'delete', id: 'x', kind: 'value', text: '', reason: 'r' };
    const cut = output.parse({ ops: Array(AI_NOTES_MAX_OPS + 3).fill(op) }).ops;
    expect(cut.kept).toHaveLength(AI_NOTES_MAX_OPS);
    expect(cut.proposed).toBe(AI_NOTES_MAX_OPS + 3);
    expect(output.parse({ ops: [] }).ops).toEqual({ proposed: 0, kept: [] });
    expect(output.safeParse({ ops: [{ ...op, kind: 'diagnosis' }] }).success).toBe(false);
  });

  it('sends a closed JSON schema with every slot field required', () => {
    const schema = outputSchema(profileNotesRequest('en', input).output) as unknown as {
      properties: { ops: { items: { required: string[]; additionalProperties: boolean } } };
    };
    expect(schema.properties.ops.items.required.sort()).toEqual(['id', 'kind', 'op', 'reason', 'text']);
    expect(schema.properties.ops.items.additionalProperties).toBe(false);
  });
});
