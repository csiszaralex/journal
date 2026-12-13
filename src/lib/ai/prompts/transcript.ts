// The transcript-correction request (`/api/transcribe`, when correction is on):
// its prompt and the answer it accepts. Pure, so a script can send it.

import type { AiRequest } from '@/lib/ai/ask';
import { z } from 'zod';

/**
 * Room for the corrected text of a 10-minute recording (MAX_RECORDING_MS).
 * Measured: Hungarian runs 3.11 Claude tokens per word (699 words = 2171
 * tokens, messages.countTokens on Opus 5.5), and the author dictates about
 * 138 words a minute (697 words in 5.06 minutes), so 10 minutes is about
 * 4,300 tokens before the JSON wrapper. 8192 also covers a fast 180 words a
 * minute (about 5,600 tokens).
 */
const MAX_TOKENS = 8192;

const SYSTEM_PROMPT = `You correct the raw speech-to-text transcript of a dictated journal entry. The language may be Hungarian or English; keep the language of the transcript.

You MAY:
1. Fix punctuation and capitalisation.
2. Fix words that were plainly misheard, judging by the context (for example "cloud" becomes "Claude" when an AI assistant is meant).
3. Remove repetitions made while thinking (for example a doubled "hogy" or "the the").
4. Write numbers as digits.

You MUST NOT rephrase, shorten, add to or translate the text. Keep the speaker's words, order and style. If nothing needs fixing, return the text unchanged.

Return only the corrected text in the "text" field.`;

export function transcriptCorrectionRequest(raw: string) {
  return {
    system: SYSTEM_PROMPT,
    user: raw,
    maxTokens: MAX_TOKENS,
    output: z.object({ text: z.string() }),
  } satisfies AiRequest;
}
