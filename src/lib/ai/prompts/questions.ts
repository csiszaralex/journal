// The follow-up question request (`/api/ai/questions`): its prompt and the
// answer it accepts, from data the route reads. Pure, so a script can send it.

import type { Locale } from '@/i18n/locales';
import { exactList, type AiRequest } from '@/lib/ai/ask';
import { PROMPT_LANGUAGE, type PromptLanguage } from '@/lib/ai/prompt-language';
import { QA_PLACEHOLDER_MAX_LENGTH, QA_QUESTION_MAX_LENGTH } from '@/lib/ai/question-config';
import { daysBetweenISO } from '@/lib/date';
import type { EntryKind } from '@/lib/entry-kind';
import { z } from 'zod';

/** One question with the placeholder of its answer box; absent when the model's
 *  was blank or too long. */
export type QuestionItem = { question: string; placeholder?: string };

/** A placeholder worth showing: trimmed, and not blank or over the cap. A bad
 *  one is dropped rather than failing the request, since it is cosmetic. */
function cleanPlaceholder(raw: string): string | undefined {
  const text = raw.trim();
  return text.length > 0 && text.length <= QA_PLACEHOLDER_MAX_LENGTH ? text : undefined;
}

/** The few-shot examples as rule 1 renders them: `"…", "…", "…"`. */
function quoted(examples: readonly string[]): string {
  return examples.map((q) => `"${q}"`).join(', ');
}

/**
 * The system prompt in one language.
 *
 * The instructions stay English in both languages on purpose — they are prompt
 * engineering, not copy anyone reads. What is interpolated is the language the
 * model must answer in and the few-shot questions, which have to be written in
 * that same language or they demonstrate the wrong thing. See
 * `@/lib/ai/prompt-language`.
 */
function buildSystemPrompt(lang: PromptLanguage): string {
  return `You are an assistant for a daily reflective journal. The user is currently writing today's entry and wants follow-up questions that help them describe today more accurately and notice things they might otherwise gloss over.

You receive:
- The past few days of journal entries with their tags (topic labels) and emotions (how the user felt)
- Optionally, what the user has already written for today
- Optionally, questions they have already received and want to keep — you MUST NOT duplicate or paraphrase these

Your job: generate N open-ended questions that pull on specific threads from the past entries.

Hard rules — these are strictly enforced:
1. Each question must reference a SPECIFIC concrete detail from the past entries: a plan that was mentioned, a worry that was expressed, a person or activity named, a recurring tag/theme. Generic catch-all questions are forbidden. Examples of BAD questions (do not produce these or anything like them): ${quoted(lang.questions.badExamples)}. Examples of GOOD questions: ${quoted(lang.questions.goodExamples)}
2. Open-ended only. No yes/no questions, no questions answerable with a single word.
3. One sentence per question, asking about one thing. Never join a second question onto it with "and": two threads are two questions, and when there are more threads than questions, pick the strongest. Conversational, not formal.
4. Do not ask about content the user has already written for today.
5. If existing questions are provided, your new questions must explore SUBSTANTIVELY different topics or angles. No paraphrasing of the existing ones.
6. If two past days mention the same thread (e.g. a recurring worry, an unfinished task) or share an emotional thread (e.g. recurring frustration, sustained tiredness), prefer asking about the continuation/resolution of it.
7. Give each question a placeholder for its answer box that invites the user to start writing. Match the question's weight: playful or witty for a light question, warm and calm for a serious or painful one. It may be a short unfinished sentence opening ending in "…" that the user continues. At most ${QA_PLACEHOLDER_MAX_LENGTH} characters, never a dash (– or —) inside it, never repeating the question, in the same language and the same casual register as the question.

${lang.questions.outputRule}`;
}

/**
 * Both languages, built once at module load rather than per request.
 *
 * The block goes out under `cache_control`, and a cached prefix is a byte
 * match: rebuilding the string per request would be fine as long as it is
 * identical, but building it once makes that impossible to get wrong later.
 * Each language is its own prefix and so its own cache entry, which costs
 * nothing in practice — a request is served in one language, and a given
 * install almost always stays in one.
 *
 * Worth knowing before reasoning about any of this: nothing is cached today.
 * The model's minimum cacheable prefix is 1024 tokens and all three of these
 * prompts are well under it (this one, the longest, measured around 540 before
 * the placeholder rule, which adds well under a hundred), so the
 * `cache_control` below is accepted, writes nothing, and reports zero created
 * tokens rather than an error. It is kept because it costs nothing and becomes
 * correct the moment the prompt grows past the minimum — but do not read a
 * cache hit into it as things stand.
 */
const SYSTEM_PROMPT: Record<Locale, string> = {
  en: buildSystemPrompt(PROMPT_LANGUAGE.en),
  hu: buildSystemPrompt(PROMPT_LANGUAGE.hu),
};

function ageLabel(entryDate: string, referenceDate: string): string {
  const days = daysBetweenISO(entryDate, referenceDate);
  if (days <= 0) return 'same day';
  if (days === 1) return 'yesterday';
  return `${days} days ago`;
}

/** A recap being written: the period it covers, and the intentions live in it. */
export type SummaryContext = {
  periodStart: string;
  periodEnd: string;
  intentions: { text: string; status: string; due_date: string | null }[];
};

export type PriorDay = {
  entry_date: string;
  kind: EntryKind;
  period_start: string | null;
  text: string;
  tagNames: string[];
  emotionNames: string[];
  qaPairs: { question: string; answer: string }[];
};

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

function buildUserMessage(
  referenceDate: string,
  priorDays: PriorDay[],
  todayText: string | undefined,
  existingQuestions: string[] | undefined,
  rejectedQuestions: string[] | undefined,
  count: number,
  gapThreshold: number,
  summary: SummaryContext | null,
  lang: PromptLanguage,
): string {
  const priorSection =
    priorDays.length === 0
      ? '(no prior entries)'
      : priorDays
          .map((d) => {
            const tagLabels = d.tagNames.length > 0 ? d.tagNames.join(', ') : 'none';
            const emotionLabels = d.emotionNames.length > 0 ? d.emotionNames.join(', ') : 'none';
            const qaSection =
              d.qaPairs.length > 0
                ? '\n\nQ&A from this day:\n' +
                  d.qaPairs.map((p) => `- Q: ${p.question}\n  A: ${p.answer}`).join('\n')
                : '';
            const body = d.text.trim().length > 0 ? d.text : '(no free text — only the Q&A below)';
            return `### ${entryHeading(d, referenceDate)} (tags: ${tagLabels} | emotions: ${emotionLabels})\n${body}${qaSection}`;
          })
          .join('\n\n');

  const todaySection = todayText && todayText.trim().length > 0 ? todayText : '(empty so far)';

  const existingSection =
    existingQuestions && existingQuestions.length > 0
      ? `\n\n## Questions already shown to the user (do NOT duplicate or paraphrase any of these):\n${existingQuestions.map((q) => `- ${q}`).join('\n')}`
      : '';

  // Without this list the model only ever saw the question currently in the
  // slot, so regenerating swung back to the theme it had just replaced and
  // alternated between two topics.
  const rejectedSection =
    rejectedQuestions && rejectedQuestions.length > 0
      ? `\n\n## Questions the user already rejected (regenerated away). Do NOT suggest any of these, a paraphrase, or another question on the same theme; pick a different thread from the entries:\n${rejectedQuestions.map((q) => `- ${q}`).join('\n')}`
      : '';

  const newestPriorDate = priorDays.length > 0 ? priorDays[priorDays.length - 1].entry_date : null;
  const gapDays = newestPriorDate ? daysBetweenISO(newestPriorDate, referenceDate) : null;

  // The summary block already carries the "user has been away" framing, so
  // the two must never render together — they would contradict each other in tone.
  const gapSection =
    !summary && gapDays !== null && gapDays >= gapThreshold
      ? `\n\n## Important — the user has been away\nThe most recent entry above is ${gapDays} days old. Do NOT ask about day-to-day continuations as if they just happened. Ask what became of the threads left open back then, and what filled the silence since. Anchor each question in a specific detail from those older entries, but phrase it across the elapsed time.`
      : '';

  // The summary block covers the no-history case with its own instruction
  // below, and the two must never render together — "ask orienting questions
  // about today" directly contradicts "never ask about today".
  const noHistorySection =
    !summary && priorDays.length === 0
      ? `\n\n## Important — no prior entries\nThis is the user's first entry, so rule 1 cannot be satisfied from past entries. Use the user context block above instead (bio and known facts), and ask orienting questions about today. Still no generic filler like "How are you feeling?".`
      : '';

  const summarySection = summary
    ? `\n\n## What the user is writing now\nThis is NOT a single day. The user is writing one recap covering ${summary.periodStart} to ${summary.periodEnd} (${daysBetweenISO(summary.periodStart, summary.periodEnd) + 1} days), a period they did not journal at all. The entries above are from BEFORE that period.\n\nAsk about the period as a whole: what became of the threads left open before it, what changed across it, what stands out in hindsight. Never ask about "today" — there is no single day here.${
        summary.intentions.length > 0
          ? `\n\nIntentions that were live during this period — good material for "what came of it?" questions:\n${summary.intentions
              .map((i) => `- ${i.text} (status: ${i.status}${i.due_date ? `, due: ${i.due_date}` : ''})`)
              .join('\n')}`
          : ''
      }${
        priorDays.length === 0
          ? `\n\nThere are no earlier entries to draw on here, so rule 1 cannot be satisfied from history. Use the user context block above instead (bio and known facts), and ask about the period itself. Still no generic filler.`
          : ''
      }`
    : '';

  return `## Today: ${referenceDate}\n\n## Previous days:\n\n${priorSection}\n\n## Today's draft (not yet saved):\n${todaySection}${existingSection}${rejectedSection}${gapSection}${noHistorySection}${summarySection}\n\n## Task\n${lang.questions.taskLine(count)}`;
}

function buildProfileContext(
  bio: string,
  qaItems: { question: string; answer: string | null }[],
  facts: { text: string }[],
): string | null {
  const answered = qaItems.filter((q) => q.answer && q.answer.trim().length > 0);
  const ownFacts = facts.filter((f) => f.text.trim().length > 0);
  if (!bio.trim() && answered.length === 0 && ownFacts.length === 0) return null;

  const lines: string[] = [
    '[User context — use this to personalize questions and avoid asking things already known]',
  ];
  if (bio.trim()) lines.push(`Bio: "${bio.trim()}"`);
  if (ownFacts.length > 0) {
    lines.push('Facts the user wrote about themselves:');
    ownFacts.forEach((f) => lines.push(`- ${f.text.trim()}`));
  }
  if (answered.length > 0) {
    lines.push('Known facts:');
    answered.forEach((q) => lines.push(`- Q: ${q.question} / A: ${q.answer}`));
  }
  return lines.join('\n');
}

export type QuestionsInput = {
  /** The date being written, which every age and gap is measured from. */
  referenceDate: string;
  /** The prior entries to draw on, oldest first. */
  priorDays: PriorDay[];
  todayText?: string;
  existingQuestions?: string[];
  rejectedQuestions?: string[];
  count: number;
  /** Days without an entry that count as the user having been away. */
  gapThreshold: number;
  summary: SummaryContext | null;
  bio: string;
  profileQa: { question: string; answer: string | null }[];
  /** The facts the user wrote about themselves. */
  profileFacts: { text: string }[];
};

/** The request for `input.count` questions in `locale`, the language the
 *  model must answer in. */
export function questionsRequest(locale: Locale, input: QuestionsInput) {
  const lang = PROMPT_LANGUAGE[locale];
  const baseUserMessage = buildUserMessage(
    input.referenceDate,
    input.priorDays,
    input.todayText,
    input.existingQuestions,
    input.rejectedQuestions,
    input.count,
    input.gapThreshold,
    input.summary,
    lang,
  );
  const profileContext = buildProfileContext(input.bio, input.profileQa, input.profileFacts);

  return {
    system: SYSTEM_PROMPT[locale],
    user: profileContext ? `${profileContext}\n\n${baseUserMessage}` : baseUserMessage,
    maxTokens: 1024,
    // The question is no longer than an entry stores, or it could not be saved.
    // The placeholder is required in the JSON schema (the model always writes
    // one) but never fails the parse: see `cleanPlaceholder`.
    output: z.object({
      questions: exactList(
        input.count,
        'question',
        z.object({
          question: z.string().min(1).max(QA_QUESTION_MAX_LENGTH),
          placeholder: z.string().transform(cleanPlaceholder),
        }),
      ),
    }),
  } satisfies AiRequest;
}
