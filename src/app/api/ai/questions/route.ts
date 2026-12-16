export const dynamic = 'force-dynamic';

import { ENTRY_KINDS } from '@/lib/entry-kind';
import { listIntentionsForPeriod } from '@/db/queries/intentions';
import { listLiveNotes } from '@/db/queries/ai-notes';
import { lockCurrentProfileVersion } from '@/db/queries/profile';
import { getNumericSetting } from '@/db/queries/settings';
import { AI_HISTORY_ENTRIES } from '@/lib/ai/history-config';
import { respondWithAnswer } from '@/lib/ai/respond';
import { entryRefs, noteRefs, profileRefs, recentEntries, toPriorDay } from '@/lib/ai/prompt-context';
import { questionsRequest } from '@/lib/ai/prompts/questions';
import { getDict, getLocale } from '@/i18n/request';
import { withSession } from '@/lib/api-route';
import { limitAi } from '@/lib/rate-limit';
import { ISO_DAY_PATTERN, journalToday, shiftDaysISO } from '@/lib/date';
import { SUMMARY_GAP_DAYS, SUMMARY_HISTORY_ENTRIES } from '@/lib/summary-config';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import {
  MAX_REJECTED_QUESTIONS,
  QA_PAIRS_PER_ENTRY_MAX,
  QA_QUESTION_MAX_LENGTH,
} from '@/lib/ai/question-config';

const requestSchema = z.object({
  todayText: z.string().max(4000).optional(),
  count: z.number().int().min(1).max(5).optional(),
  existingQuestions: z
    .array(z.string().min(1).max(QA_QUESTION_MAX_LENGTH))
    .max(QA_PAIRS_PER_ENTRY_MAX)
    .optional(),
  rejectedQuestions: z
    .array(z.string().min(1).max(QA_QUESTION_MAX_LENGTH))
    .max(MAX_REJECTED_QUESTIONS)
    .optional(),
  referenceDate: z
    .string()
    .regex(ISO_DAY_PATTERN)
    .optional(),
  mode: z.enum(ENTRY_KINDS).optional(),
  periodStart: z
    .string()
    .regex(ISO_DAY_PATTERN)
    .optional(),
});

export const POST = withSession(async (req) => {
  const d = await getDict();
  // The language the model must answer in, resolved once for the whole
  // request: the same setting that decides the interface language.
  const locale = await getLocale();
  let rawBody: unknown;
  try {
    rawBody = await req.json();
  } catch {
    rawBody = {};
  }
  const parsed = requestSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json({ error: d.errors.api.invalidRequestBody }, { status: 400 });
  }
  const mode = parsed.data.mode ?? 'daily';
  if (mode === 'summary' && !parsed.data.periodStart) {
    return NextResponse.json({ error: d.errors.api.invalidRequestBody }, { status: 400 });
  }
  const { todayText, existingQuestions, rejectedQuestions } = parsed.data;
  const count = parsed.data.count ?? 3;

  // The date being written — not necessarily today, since the form supports
  // backdating. Everything (filtering, ages, gap detection) is relative to it.
  const referenceDate = parsed.data.referenceDate ?? journalToday();

  // How many prior entries to feed the AI (configurable in Settings).
  const historyEntries = getNumericSetting(AI_HISTORY_ENTRIES);
  // The gap threshold that also drives the home-page banner (single knob).
  const gapThreshold = getNumericSetting(SUMMARY_GAP_DAYS);
  const periodStart = parsed.data.periodStart;
  // In summary mode the period itself is empty by definition, so the window
  // comes from the entries strictly BEFORE periodStart, not around referenceDate.
  const windowEntries = recentEntries({
    toDate: mode === 'summary' && periodStart ? shiftDaysISO(periodStart, -1) : referenceDate,
    size: mode === 'summary' ? SUMMARY_HISTORY_ENTRIES : historyEntries,
    // Drop the entry currently being written — a DAILY one shares its date with
    // the reference date. A summary ending on that date is a different entry
    // covering a whole range, and it is the most relevant context there is when
    // the user backfills the last day of a gap it recaps, so it stays (labelled
    // as a range by renderPriorDay, the way this route treats every summary).
    skip: (e) => e.version.kind !== 'summary' && e.version.entry_date === referenceDate,
  });
  const priorDays = windowEntries.map(toPriorDay);

  const summaryContext =
    mode === 'summary' && periodStart
      ? {
          periodStart,
          periodEnd: referenceDate,
          intentions: listIntentionsForPeriod(periodStart, referenceDate).map((i) => ({
            text: i.text,
            status: i.status,
            due_date: i.due_date,
          })),
        }
      : null;

  // Locked here, right before the model is called: a later profile edit then
  // becomes a new version instead of rewriting the one this request sent.
  const profile = lockCurrentProfileVersion();

  // The stored texts the prompt quotes, so the AI log keeps a reference
  // instead of a copy (see src/lib/ai-log/placeholders.ts).
  const notes = listLiveNotes();
  const refs = [...entryRefs(windowEntries), ...(profile ? profileRefs(profile) : []), ...noteRefs(notes)];

  return respondWithAnswer({
    feature: 'questions',
    d,
    request: questionsRequest(locale, {
      referenceDate,
      priorDays,
      todayText,
      existingQuestions,
      rejectedQuestions,
      count,
      gapThreshold,
      summary: summaryContext,
      bio: profile?.bio ?? '',
      profileQa: profile?.qa ?? [],
      profileFacts: profile?.facts ?? [],
      notes,
    }),
    refs,
    meta: { mode, count },
  });
}, { limit: limitAi, limitMessage: (d) => d.errors.api.tooFast });

