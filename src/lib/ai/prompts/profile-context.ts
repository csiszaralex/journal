// How the prompts show what the profile holds: the part the user wrote (bio,
// own facts, answered Q&A) and the AI's notes. `renderOwnProfile` serves the
// follow-up questions prompt (questions.ts) and the profile-notes prompt
// (profile-notes.ts); `renderOwnFacts` and `renderInferredNotes` serve the
// profile questions prompt (profile-questions.ts), and `renderInferredNotes`
// the questions prompt too. The filtering and trimming live here. The AI log
// references (`profileRefs` in src/lib/ai/prompt-context.ts) use the same
// helpers, so a reference holds exactly what the prompt renders. Pure.

import type { AiNoteKind } from '@/lib/ai-notes-config';

/** A note as the prompts take it. */
export type PromptNote = { kind: AiNoteKind; text: string };

/** The bio as the prompts render it. */
export function promptBio(bio: string): string {
  return bio.trim();
}

/** A fact of the user's own as the prompts render it. */
export function promptFactText(text: string): string {
  return text.trim();
}

/** What the user wrote about themselves. */
export type OwnProfile = {
  bio: string;
  qa: { question: string; answer: string | null }[];
  facts: { text: string }[];
};

/** The headings of the lists inside the user-written part; each prompt words
 *  its own. */
export type OwnProfileLabels = { facts: string; answers: string };

/** One line per non-blank fact of the user's own, as the prompts render it.
 *  Empty when there is none. */
export function renderOwnFacts(facts: { text: string }[]): string[] {
  return facts
    .map((f) => promptFactText(f.text))
    .filter((t) => t.length > 0)
    .map((t) => `- ${t}`);
}

/** The lines of the user-written part: the bio, the non-blank facts and the
 *  answered questions. Empty when the user wrote nothing. */
export function renderOwnProfile(own: OwnProfile, labels: OwnProfileLabels): string[] {
  const answered = own.qa.filter((q) => q.answer && q.answer.trim().length > 0);
  const facts = renderOwnFacts(own.facts);
  const bio = promptBio(own.bio);
  const lines: string[] = [];
  if (bio) lines.push(`Bio: "${bio}"`);
  if (facts.length > 0) lines.push(labels.facts, ...facts);
  if (answered.length > 0) {
    lines.push(labels.answers);
    answered.forEach((q) => lines.push(`- Q: ${q.question} / A: ${q.answer}`));
  }
  return lines;
}

/** The notes that say something about the user (every kind but `asking`). */
export function inferredNotes<T extends PromptNote>(notes: T[]): T[] {
  return notes.filter((n) => n.kind !== 'asking');
}

/** The notes that are tips for whoever asks the questions. */
export function askingNotes<T extends PromptNote>(notes: T[]): T[] {
  return notes.filter((n) => n.kind === 'asking');
}

/** One line per inferred note, with its kind. Empty when there is none. */
export function renderInferredNotes(notes: PromptNote[]): string[] {
  return inferredNotes(notes).map((n) => `- (${n.kind}) ${n.text}`);
}
