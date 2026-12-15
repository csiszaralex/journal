import type { EntryWithVersion } from '@/db/queries/entries';
import type { EntryKind } from '@/lib/entry-kind';
import { DRAFT_KEY_PREFIX } from '@/lib/offline';
import { ISO_DAY_PATTERN } from '@/lib/date';
import { z } from 'zod';

// The stored draft shape, shared by every mode — the autosave effect writes exactly
// this and the restore path validates against it. Every field stays optional so
// payloads written by earlier versions of this form still parse; baseVersion in
// particular is only ever written for edit drafts.
export const draftSchema = z.object({
  text: z.string().optional(),
  mood: z.number().nullable().optional(),
  energy: z.number().nullable().optional(),
  tags: z.string().array().optional(),
  emotions: z.string().array().optional(),
  qaPairs: z
    .object({ question: z.string(), answer: z.string(), placeholder: z.string().optional() })
    .array()
    .optional(),
  periodStart: z
    .string()
    .regex(ISO_DAY_PATTERN)
    .optional(),
  entryDate: z
    .string()
    .regex(ISO_DAY_PATTERN)
    .optional(),
  baseVersion: z.number().optional(),
  savedAt: z.number().optional(),
});
export type DraftPayload = z.infer<typeof draftSchema>;

// Summary drafts get their own namespace: a summary can end on a day that also
// has a daily entry, and the two must not overwrite each other's autosave.
//
// That namespace holds ONE fixed key rather than one per end date. A new
// summary's end date is form state that moves in place while the user trims the
// range, so a date-derived key would leave the draft written under the previous
// end date orphaned in storage — to be resurrected later into an unrelated form
// (and to drag its stale period start along with it). Only one unsaved new
// summary can exist at a time, since it lives on its own route, so a single key
// holds it and the period travels inside the payload instead of in the key.
//
// The daily branch keeps the original key format so pre-existing drafts still load.
const SUMMARY_DRAFT_KEY = `${DRAFT_KEY_PREFIX}summary:new`;
export const draftKey = (kind: EntryKind, date: string) =>
  kind === 'summary' ? SUMMARY_DRAFT_KEY : `${DRAFT_KEY_PREFIX}${date}`;
// Edits get a third namespace, keyed by entry id. An entry's date is not enough:
// the daily draft for that same date belongs to a DIFFERENT (unsaved) entry, and a
// summary edit must not land in the single unsaved-summary slot either. The id also
// keeps the key stable while the form is open — nothing about it is form state.
export const editDraftKey = (entryId: string) => `${DRAFT_KEY_PREFIX}entry:${entryId}`;

// The period the draft's text was written for. Summary drafts live under a fixed
// key, so neither end can be re-derived from it — both travel in the payload and
// are restored together or not at all. Pairing a stale start with the end this form
// happened to open on would rebuild a range the user never chose, and could invert
// it into one the save path rejects. Daily entries have no period and keep their
// date from the route.
export function draftPeriod(d: DraftPayload, isSummary: boolean) {
  return isSummary && d.periodStart && d.entryDate && d.periodStart <= d.entryDate
    ? { from: d.periodStart, to: d.entryDate }
    : null;
}

// The comparable content of an entry — everything the form can change that the
// server actually stores. Used to answer one question in three places: "does this
// differ from what is saved?", asked of the live form state, of a stored draft, and
// of what a save has just sent.
export type EntrySnapshot = {
  text: string;
  mood: number | null;
  energy: number | null;
  tags: string[];
  emotions: string[];
  qaPairs: { question: string; answer: string }[];
  // Summaries only. A daily entry has no period, and its date cannot change from
  // the form — the date controls navigate to the other day instead of moving this
  // entry — so there is nothing to compare for one.
  period: { from: string; to: string } | null;
};

// Answers are trimmed on their way to the server and blank ones are dropped there
// (see handleSubmit in EntryForm), so only answered questions can differ from what is saved.
// Generating questions and leaving them unanswered is therefore not an unsaved
// change: it must not arm the unload prompt or strand a draft the next visit would
// ask about. Unanswered questions still travel in the draft payload, so restoring a
// draft written for some other reason brings them back with it.
export const answeredPairs = (pairs: { question: string; answer: string }[]) =>
  pairs
    .map((p) => ({ question: p.question, answer: p.answer.trim() }))
    .filter((p) => p.answer.length > 0);

export function versionSnapshot(version: EntryWithVersion['version']): EntrySnapshot {
  return {
    text: version.text,
    mood: version.mood_score,
    energy: version.energy_score,
    tags: version.tags.map((t) => t.display_name),
    emotions: version.emotions.map((e) => e.display_name),
    qaPairs: answeredPairs(version.qa_pairs),
    period:
      version.kind === 'summary' && version.period_start
        ? { from: version.period_start, to: version.entry_date }
        : null,
  };
}

export function draftSnapshot(d: DraftPayload, isSummary: boolean): EntrySnapshot {
  return {
    text: d.text ?? '',
    mood: d.mood ?? null,
    energy: d.energy ?? null,
    tags: d.tags ?? [],
    emotions: d.emotions ?? [],
    qaPairs: answeredPairs(d.qaPairs ?? []),
    period: draftPeriod(d, isSummary),
  };
}

// Ordered comparison, deliberately: the form's initial state is built from these
// arrays in their stored order, so a reordered tag/emotion/question list is a real
// edit (the pickers support dragging) and deserves a draft.
export function snapshotsEqual(a: EntrySnapshot, b: EntrySnapshot): boolean {
  return (
    a.text === b.text &&
    a.mood === b.mood &&
    a.energy === b.energy &&
    // Both null for a daily entry, so this collapses to true there.
    a.period?.from === b.period?.from &&
    a.period?.to === b.period?.to &&
    a.tags.length === b.tags.length &&
    a.tags.every((t, i) => t === b.tags[i]) &&
    a.emotions.length === b.emotions.length &&
    a.emotions.every((e, i) => e === b.emotions[i]) &&
    a.qaPairs.length === b.qaPairs.length &&
    a.qaPairs.every(
      (p, i) => p.question === b.qaPairs[i].question && p.answer === b.qaPairs[i].answer,
    )
  );
}
