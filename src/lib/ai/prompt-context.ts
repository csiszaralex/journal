// What an AI prompt is given as context, read from the database: which journal
// entries, in what shape, and the AI log references for the entry and profile
// texts it quotes. Shared by the follow-up questions route and the profile
// notes writer.

import { listEntries, type EntryWithVersion } from '@/db/queries/entries';
import type { PriorDay } from '@/lib/ai/prompts/entries';
import { promptBio, promptFactText } from '@/lib/ai/prompts/profile-context';
import { refToken, type PromptRef } from '@/lib/ai-log/placeholders';
import type { ProfileVersion } from '@/lib/profile-versions';

/** Entries read beyond the window, so the ones filtered out below do not
 *  shrink it. */
const OVERFETCH = 7;

/** The pairs that carry an answer: the only ones the prompts show. */
export function answeredOf<P extends { answer: string }>(pairs: P[]): P[] {
  return pairs.filter((p) => p.answer.trim().length > 0);
}

/** The answered pairs of an entry's version (see answeredOf). */
export function answeredPairs(e: EntryWithVersion) {
  return answeredOf(e.version.qa_pairs);
}

/**
 * The latest `size` entries dated up to `toDate`, oldest first (natural
 * reading order in a prompt). Entries `skip` names are left out, and so are
 * entries with nothing written: a day is worth showing if the user wrote
 * anything at all, free text or an answer to an earlier question. Dropping
 * answer-only days would hide exactly the material these prompts produced.
 */
export function recentEntries(options: {
  toDate: string;
  size: number;
  skip: (e: EntryWithVersion) => boolean;
}): EntryWithVersion[] {
  return listEntries({ to_date: options.toDate, page_size: options.size + OVERFETCH })
    .filter((e) => !options.skip(e))
    .filter((e) => e.version.text.trim().length > 0 || answeredPairs(e).length > 0)
    .slice(0, options.size)
    .reverse();
}

/** An entry as the prompts take it. */
export function toPriorDay(e: EntryWithVersion): PriorDay {
  return {
    entry_date: e.version.entry_date,
    // Carried so the prompt can render a summary as the range it is.
    kind: e.version.kind,
    period_start: e.version.period_start,
    text: e.version.text,
    tagNames: e.version.tags.map((t) => t.display_name),
    emotionNames: e.version.emotions.map((em) => em.display_name),
    qaPairs: answeredPairs(e).map((p) => ({ question: p.question, answer: p.answer })),
  };
}

/** The stored texts a prompt quotes from `entries`, so the AI log keeps a
 *  reference instead of a copy (see src/lib/ai-log/placeholders.ts). */
export function entryRefs(entries: EntryWithVersion[]): PromptRef[] {
  return entries.flatMap((e) => [
    { token: refToken('ev', e.version.id, 'text'), value: e.version.text },
    ...answeredPairs(e).map((p) => ({
      token: refToken('ev', e.version.id, `qa.${p.position}.answer`),
      value: p.answer,
    })),
  ]);
}

/** The texts a prompt quotes from a profile version: the bio, the answers and
 *  the user's own facts, each as the prompt renders it (see profile-context.ts),
 *  so the log's placeholder matches the sent text. */
export function profileRefs(profile: ProfileVersion): PromptRef[] {
  return [
    { token: refToken('pv', profile.id, 'bio'), value: promptBio(profile.bio) },
    ...profile.qa.flatMap((q) =>
      q.answer ? [{ token: refToken('pv', profile.id, `qa.${q.position}.answer`), value: q.answer }] : [],
    ),
    ...factRefs(profile),
  ];
}

/** The user's own facts of a profile version, each as the prompts render it
 *  (see renderOwnFacts in profile-context.ts). */
export function factRefs(profile: ProfileVersion): PromptRef[] {
  return profile.facts.map((f) => ({
    token: refToken('pv', profile.id, `facts.${f.position}`),
    value: promptFactText(f.text),
  }));
}

/** The notes a prompt quotes, each by the event that wrote its text. */
export function noteRefs(notes: { lastEventId: string; text: string }[]): PromptRef[] {
  return notes.map((n) => ({ token: refToken('ne', n.lastEventId, 'text'), value: n.text }));
}
