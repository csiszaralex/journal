// The profile notes request (the writer after a save, src/lib/ai-notes-runner.ts):
// its prompt and the answer it accepts, from data the runner reads. Pure, so a
// script can send it.

import type { Locale } from '@/i18n/locales';
import type { AiRequest } from '@/lib/ai/ask';
import { PROMPT_LANGUAGE, type PromptLanguage } from '@/lib/ai/prompt-language';
import { renderPriorDay, type PriorDay } from '@/lib/ai/prompts/entries';
import { renderOwnProfile } from '@/lib/ai/prompts/profile-context';
import type { NoteOp } from '@/lib/ai-notes';
import {
  AI_NOTE_KINDS,
  AI_NOTE_MAX_LENGTH,
  AI_NOTE_REASON_MAX_LENGTH,
  AI_NOTES_MAX,
  AI_NOTES_MAX_OPS,
  AI_NOTES_PRESSURE_AT,
  type AiNoteKind,
} from '@/lib/ai-notes-config';
import { z } from 'zod';

/** What each kind means to the model; the example comes from the language. */
const KIND_MEANING: Record<AiNoteKind, string> = {
  value: 'what matters to the user; it changes slowly.',
  situation:
    "the user's present life circumstances. These go stale: re-check every situation note against the entry just saved, and update it or delete it when the entry contradicts it.",
  interest: 'an interest or a habit of the user.',
  asking: 'a tip for whoever asks the user journal questions, not a fact about the user.',
};

/**
 * The system prompt in one language. The instructions stay English in both —
 * they are prompt engineering, not copy anyone reads; the language the notes
 * are written in and the example notes follow the locale (see
 * `@/lib/ai/prompt-language`).
 */
function buildSystemPrompt(lang: PromptLanguage): string {
  const kinds = AI_NOTE_KINDS.map(
    (kind) => `- ${kind}: ${KIND_MEANING[kind]} Example: "${lang.profileNotes.kindExamples[kind]}"`,
  ).join('\n');
  return `You keep a short list of notes about the user of a personal daily journal app. The notes help another assistant ask the user more personal follow-up questions. The user can read every note, delete it, or move it into their own profile.

You are called after the user saves a journal entry, and you receive:
- What the user wrote about themselves (bio, their own facts, answers to profile questions). This is confirmed by the user; your notes never repeat it.
- Your current notes, each with its id and kind.
- Notes the user deleted: they rejected these.
- The most recent journal entries, oldest first. The one marked [JUST SAVED] is why you are called now.

Every note has exactly one kind:
${kinds}

You answer with a list of operations:
- add: a new note. Give its kind and text; leave id empty.
- update: refine the text of an existing note, named by its id. Its kind stays; the kind you send is ignored.
- delete: remove an existing note, named by its id. Leave text empty.
Every operation carries a reason: one sentence (at most ${AI_NOTE_REASON_MAX_LENGTH} characters) on what in the entries calls for it.

No change is the normal outcome. Most entries change nothing about the notes; return an empty list unless the entries clearly call for a change.

Never write a note that:
1. diagnoses the user or gives them a clinical or psychological label (such as "depressed" or "an anxious type");
2. judges the user;
3. holds sensitive details about other people;
4. generalises from a single day: a pattern must show in at least two entries, unless the user states it about themselves (such as "I'm not working");
5. repeats anything already in what the user wrote about themselves;
6. is one of the notes the user deleted, or similar to one.

Note texts are short (one sentence, at most ${AI_NOTE_MAX_LENGTH} characters), about one thing, in the third person, never with a dash (– or —) inside a sentence. Prefer refining an existing note to adding one that overlaps it.

${lang.profileNotes.outputRule}`;
}

/**
 * Both languages, built once at module load: the block goes out under
 * `cache_control`, and a cached prefix is a byte match (see SYSTEM_PROMPT in
 * questions.ts).
 */
const SYSTEM_PROMPT: Record<Locale, string> = {
  en: buildSystemPrompt(PROMPT_LANGUAGE.en),
  hu: buildSystemPrompt(PROMPT_LANGUAGE.hu),
};

export type ProfileNotesInput = {
  /** Today's journal day, which every entry's age is measured from. */
  today: string;
  bio: string;
  profileQa: { question: string; answer: string | null }[];
  /** The facts the user wrote about themselves. */
  profileFacts: { text: string }[];
  liveNotes: { id: string; kind: AiNoteKind; text: string }[];
  /** The notes the user deleted, newest first. */
  rejectedNotes: { kind: AiNoteKind; text: string }[];
  /** The recent entries, oldest first, the one just saved among them. */
  entries: (PriorDay & { justSaved: boolean })[];
};

function ownPart(input: ProfileNotesInput): string {
  const lines = renderOwnProfile(
    { bio: input.bio, qa: input.profileQa, facts: input.profileFacts },
    { facts: 'Facts:', answers: 'Answers to profile questions:' },
  );
  return lines.length > 0 ? lines.join('\n') : '(nothing yet)';
}

/** The lines on the note limit, or null while the list is short. */
function limitSection(live: number): string | null {
  if (live < AI_NOTES_PRESSURE_AT) return null;
  const lines = [
    `Notes: ${live} of ${AI_NOTES_MAX}. Before adding, delete notes that are no longer current or merge overlapping ones.`,
  ];
  if (live >= AI_NOTES_MAX) lines.push('The list is full: you may not add, only update or delete.');
  return lines.join('\n');
}

function buildUserMessage(input: ProfileNotesInput): string {
  const sections = [
    `## Today: ${input.today}`,
    `## What the user wrote about themselves\n${ownPart(input)}`,
    `## Your current notes\n${
      input.liveNotes.length > 0
        ? input.liveNotes.map((n) => `- [${n.id}] (${n.kind}) ${n.text}`).join('\n')
        : '(none yet)'
    }`,
  ];
  if (input.rejectedNotes.length > 0) {
    sections.push(
      `## Notes the user deleted (rejected). Do NOT write any of these again, or a note similar to one:\n${input.rejectedNotes
        .map((n) => `- (${n.kind}) ${n.text}`)
        .join('\n')}`,
    );
  }
  sections.push(
    `## Recent entries (oldest first)\n\n${input.entries
      .map((e) => renderPriorDay(e, input.today, e.justSaved ? ' [JUST SAVED]' : ''))
      .join('\n\n')}`,
  );
  const limit = limitSection(input.liveNotes.length);
  if (limit) sections.push(`## Note limit\n${limit}`);
  sections.push(
    '## Task\nCheck your notes against the entry marked [JUST SAVED] and return the operations to apply, or an empty list when nothing should change.',
  );
  return sections.join('\n\n');
}

/**
 * One operation as the model writes it. Structured outputs want every field,
 * so each slot has all of them, and the ones its `op` does not use are
 * ignored (see toNoteOp).
 */
const opSlot = z.object({
  op: z.enum(['add', 'update', 'delete']),
  id: z.string(),
  kind: z.enum(AI_NOTE_KINDS),
  text: z.string(),
  reason: z.string(),
});

/** The reason as stored: trimmed, and null when that leaves it empty or longer
 *  than AI_NOTE_REASON_MAX_LENGTH (the op still applies without one). */
function cleanReason(raw: string): string | null {
  const reason = raw.trim();
  return reason === '' || reason.length > AI_NOTE_REASON_MAX_LENGTH ? null : reason;
}

function toNoteOp(slot: z.output<typeof opSlot>): NoteOp {
  const reason = cleanReason(slot.reason);
  if (slot.op === 'add') return { op: 'add', kind: slot.kind, text: slot.text, reason };
  if (slot.op === 'update') return { op: 'update', id: slot.id, text: slot.text, reason };
  return { op: 'delete', id: slot.id, reason };
}

/** The request in `locale`, the language the notes are written in. */
export function profileNotesRequest(locale: Locale, input: ProfileNotesInput) {
  return {
    system: SYSTEM_PROMPT[locale],
    user: buildUserMessage(input),
    maxTokens: 1024,
    // The list is free in length (and most often empty), so it is a plain
    // array; structured outputs cannot bound one (see exactList in ask.ts), so
    // past AI_NOTES_MAX_OPS the rest is cut here. `proposed` keeps the count
    // before the cut, for the run's log line. Whether each op holds against
    // the live notes is planNoteOps' call, not the parse's.
    output: z.object({
      ops: z.array(opSlot).transform((slots) => ({
        proposed: slots.length,
        kept: slots.slice(0, AI_NOTES_MAX_OPS).map(toNoteOp),
      })),
    }),
  } satisfies AiRequest;
}
