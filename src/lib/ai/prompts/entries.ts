// How a prompt shows journal entries: one block per entry, dated relative to
// the day the prompt is about. Shared by the follow-up questions and the
// profile notes prompts. Pure, so a script can build the same text.

import { daysBetweenISO } from '@/lib/date';
import type { EntryKind } from '@/lib/entry-kind';

export type PriorDay = {
  entry_date: string;
  kind: EntryKind;
  period_start: string | null;
  text: string;
  tagNames: string[];
  emotionNames: string[];
  qaPairs: { question: string; answer: string }[];
};

function ageLabel(entryDate: string, referenceDate: string): string {
  const days = daysBetweenISO(entryDate, referenceDate);
  if (days <= 0) return 'same day';
  if (days === 1) return 'yesterday';
  return `${days} days ago`;
}

/**
 * The dated header of one prior entry. A summary is a range, not a day —
 * rendering it as `### 2026-08-18 — yesterday` would present a 48-day recap as
 * a single day, exactly the confusion this feature exists to remove. Summaries
 * are labelled, never filtered out: the recap IS the record of the gap.
 * The daily form is unchanged.
 */
function entryHeading(d: Pick<PriorDay, 'entry_date' | 'kind' | 'period_start'>, referenceDate: string): string {
  if (d.kind === 'summary' && d.period_start) {
    const spanDays = daysBetweenISO(d.period_start, d.entry_date) + 1;
    // Aged by the END date: that is when the period closed.
    return `${d.period_start} – ${d.entry_date} — recap of ${spanDays} days, ending ${ageLabel(d.entry_date, referenceDate)}`;
  }
  return `${d.entry_date} — ${ageLabel(d.entry_date, referenceDate)}`;
}

/**
 * One entry as a prompt shows it: its dated heading with tags and emotions, its
 * text and its answered Q&A. `marker` is appended to the heading's date part
 * (the profile notes prompt marks the entry just saved with it).
 */
export function renderPriorDay(d: PriorDay, referenceDate: string, marker = ''): string {
  const tagLabels = d.tagNames.length > 0 ? d.tagNames.join(', ') : 'none';
  const emotionLabels = d.emotionNames.length > 0 ? d.emotionNames.join(', ') : 'none';
  const qaSection =
    d.qaPairs.length > 0
      ? '\n\nQ&A from this day:\n' +
        d.qaPairs.map((p) => `- Q: ${p.question}\n  A: ${p.answer}`).join('\n')
      : '';
  const body = d.text.trim().length > 0 ? d.text : '(no free text — only the Q&A below)';
  return `### ${entryHeading(d, referenceDate)}${marker} (tags: ${tagLabels} | emotions: ${emotionLabels})\n${body}${qaSection}`;
}
