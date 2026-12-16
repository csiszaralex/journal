// The profile-question request (`/api/ai/profile-questions`): its prompt and
// the answer it accepts, from data the route reads. Pure, so a script can send it.

import type { Locale } from '@/i18n/locales';
import type { AiRequest } from '@/lib/ai/ask';
import { PROMPT_LANGUAGE, type PromptLanguage } from '@/lib/ai/prompt-language';
import { renderInferredNotes, renderOwnFacts, type PromptNote } from '@/lib/ai/prompts/profile-context';
import { PROFILE_QUESTION_MAX_LENGTH, PROFILE_QUESTIONS_PER_GENERATION as PER_GENERATION } from '@/lib/profile-config';
import { z } from 'zod';

/**
 * The system prompt in one language. The instructions stay English in both —
 * they are prompt engineering, not copy anyone reads; only the language the
 * model must answer in follows the locale. See `@/lib/ai/prompt-language`.
 */
function buildSystemPrompt(lang: PromptLanguage): string {
  return `You are a helper for a personal daily journal app. The user wants to build a personal context profile so the AI can ask more relevant journal questions in the future.

Your job: generate open-ended questions about the user's life circumstances that, when answered, would help personalize future journal questions. Focus on: occupation/work, family situation, hobbies/interests, home/location, recurring habits or routines.

Hard rules:
1. Do NOT generate questions already present in the existing list (provided below).
2. Each question must be a single sentence asking about one thing; never join a second question onto it with "and". Conversational, not formal.
3. Questions must be open-ended (not yes/no).
4. Generate between ${PER_GENERATION.min} and ${PER_GENERATION.max} questions.
5. You may be given notes an AI inferred about the user. They are unconfirmed. Do NOT ask about what they already say; a question that would confirm or correct an uncertain note is welcome.
6. You may be given facts the user confirmed about themselves. Do NOT ask about anything they already say.

${lang.profileQuestions.outputRule}`;
}

/**
 * Both languages, built once at module load rather than per request: the block
 * goes out under `cache_control`, and a cached prefix is a byte match. Each
 * language is its own prefix and so its own cache entry, which costs nothing
 * in practice — a request is served in one language.
 */
const SYSTEM_PROMPT: Record<Locale, string> = {
  en: buildSystemPrompt(PROMPT_LANGUAGE.en),
  hu: buildSystemPrompt(PROMPT_LANGUAGE.hu),
};

/** The request in `locale`, the language the model must answer in, given
 *  every question the profile already has, the AI's notes about the user and
 *  the facts the user wrote about themselves. */
export function profileQuestionsRequest(
  locale: Locale,
  existingQuestions: string[],
  notes: PromptNote[],
  facts: { text: string }[],
) {
  const lang = PROMPT_LANGUAGE[locale];
  const confirmed = renderOwnFacts(facts);
  // Never the asking tips: they are about how to ask, not about the user.
  const inferred = renderInferredNotes(notes);
  const user = [
    '## Questions already in profile (do NOT duplicate or paraphrase any of these):',
    existingQuestions.length > 0 ? existingQuestions.map((q) => `- ${q}`).join('\n') : '(none yet)',
    '',
    ...(confirmed.length > 0
      ? ['## Confirmed by the user (facts they wrote about themselves; do not ask about these):', ...confirmed, '']
      : []),
    ...(inferred.length > 0
      ? [
          '## What an AI inferred about the user (unconfirmed notes; do not ask what they already say):',
          ...inferred,
          '',
        ]
      : []),
    '## Task',
    lang.profileQuestions.taskLine,
  ].join('\n');

  return {
    system: SYSTEM_PROMPT[locale],
    user,
    maxTokens: 512,
    output: z.object({
      questions: z
        .array(z.string().min(1).max(PROFILE_QUESTION_MAX_LENGTH))
        .min(PER_GENERATION.min)
        // Structured outputs cannot cap the list, so the extra ones are cut here.
        .transform((questions) => questions.slice(0, PER_GENERATION.max)),
    }),
  } satisfies AiRequest;
}
