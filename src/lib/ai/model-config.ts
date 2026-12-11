// The model the AI routes use and how it is asked. Free of server imports, so
// the comparison script (scripts/ai-compare) sends exactly what the app sends.
// Why this model: docs/ai-compare/README.md.

import type { AiRequest, AskOptions } from '@/lib/ai/ask';

export const QUESTIONS_MODEL = 'claude-opus-5-5';

/** Opus 5.5's default, set explicitly so a change of default cannot move it. */
const EFFORT = 'medium';

/**
 * Tokens the model may spend thinking, on top of each request's answer
 * budget: Opus 5.5 always may think, and `max_tokens` caps thinking and the
 * answer together. In the comparison no call used more than 488 in all, and
 * an emotion suggestion, with an answer budget of 256, used up to 410.
 */
const THINKING_ALLOWANCE = 2048;

/** The settings every AI route sends `request` with. */
export function askOptionsFor(request: AiRequest): AskOptions {
  return { effort: EFFORT, maxTokens: request.maxTokens + THINKING_ALLOWANCE };
}
