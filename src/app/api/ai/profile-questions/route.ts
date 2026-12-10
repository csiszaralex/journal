export const dynamic = 'force-dynamic';

import { listProfileQa } from '@/db/queries/profile';
import { respondWithForcedTool } from '@/lib/ai/forced-tool';
import { PROMPT_LANGUAGE, type PromptLanguage } from '@/lib/ai/prompt-language';
import type { Locale } from '@/i18n/locales';
import { getDict, getLocale } from '@/i18n/request';
import { withSession } from '@/lib/api-route';
import { PROFILE_QUESTION_MAX_LENGTH, PROFILE_QUESTIONS_PER_GENERATION as PER_GENERATION } from '@/lib/profile-config';
import { limitAi } from '@/lib/rate-limit';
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
2. Each question must be a single sentence. Conversational, not formal.
3. Questions must be open-ended (not yes/no).
4. Generate between ${PER_GENERATION.min} and ${PER_GENERATION.max} questions.

${lang.profileQuestions.outputRule}

Return your questions ONLY via the submit_questions tool. No free text.`;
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


export const POST = withSession(async () => {
  const d = await getDict();
  // The language the model must answer in, resolved once for the whole
  // request: the same setting that decides the interface language.
  const locale = await getLocale();
  const lang = PROMPT_LANGUAGE[locale];
  // Read here rather than sent by the client: the database has every question,
  // so the list cannot outgrow a request limit (it used to stop at 20, and every
  // generation after that failed) or differ from what is stored.
  const existingQuestions = listProfileQa().map((q) => q.question);

  const userMessage = [
    '## Questions already in profile (do NOT duplicate or paraphrase any of these):',
    existingQuestions.length > 0 ? existingQuestions.map((q) => `- ${q}`).join('\n') : '(none yet)',
    '',
    '## Task',
    lang.profileQuestions.taskLine,
  ].join('\n');

  return respondWithForcedTool({
    event: 'ai.profile-questions',
    d,
    system: SYSTEM_PROMPT[locale],
    user: userMessage,
    maxTokens: 512,
    tool: {
      name: 'submit_questions',
      description: lang.profileQuestions.toolDescription,
      output: z.object({
        questions: z
          .array(z.string().min(1).max(PROFILE_QUESTION_MAX_LENGTH))
          .min(PER_GENERATION.min)
          // Strict mode cannot cap the list, so the extra ones are cut here.
          .transform((questions) => questions.slice(0, PER_GENERATION.max)),
      }),
    },
  });
}, { limit: limitAi, limitMessage: (d) => d.errors.api.tooFast });

