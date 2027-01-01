// The logging layer: the app's model and transcription calls go through these
// two functions, which make the call and write one `ai_calls` row for it.
// `askStructured` and `transcribe` stay free of the database, so a script can
// call them directly, unlogged (scripts/ai-compare calls `askStructured`;
// scripts/stt-compare has its own Scribe request).
//
// A failure to write the row never fails the call: it is caught and reported
// by its error name only. Nothing here writes a prompt or an answer to the
// console.

import type Anthropic from '@anthropic-ai/sdk';
import type { z } from 'zod';
import { recordAiCall, type NewAiCall } from '@/db/queries/ai-calls';
import { askStructured, type AiAnswer, type AiRequest, type AskOptions } from '@/lib/ai/ask';
import { SCRIBE_MODEL, transcribe, type ScribeResult } from '@/lib/dictation/scribe';
import type { AiFeature } from './features';
import { sha256Hex } from './hash';
import { compressPrompt, type PromptRef } from './placeholders';
import { claudeCostUsd, scribeCost } from './pricing';

export type { AiFeature } from './features';

/** The columns a call leaves empty unless it fills them. */
const EMPTY = {
  system: null,
  user_text: null,
  placeholders: false,
  user_text_sha256: null,
  response_text: null,
  stop_reason: null,
  input_tokens: null,
  output_tokens: null,
  cache_read_tokens: null,
  cache_write_tokens: null,
  thinking_tokens: null,
  audio_ms: null,
  audio_bytes: null,
  cost_usd: null,
  credits: null,
  meta: null,
} satisfies Partial<NewAiCall>;

/** Builds and writes the row and returns its id, or null when writing failed;
 *  building is inside the guard too, so a bug in it (compression, cost)
 *  cannot fail the call either. */
function record(row: () => NewAiCall): string | null {
  try {
    return recordAiCall(row());
  } catch (err) {
    console.error('[ai-log]', err instanceof Error ? err.name : 'exception');
    return null;
  }
}

/** The user message with placeholders and the sent text's hash, or as sent if
 *  compression throws, so the row is still written. */
function compressedOrRaw(
  text: string,
  refs: PromptRef[],
): { stored: string; placeholders: boolean; sha256: string | null } {
  try {
    const compressed = compressPrompt(text, refs);
    return { ...compressed, sha256: compressed.placeholders ? sha256Hex(text) : null };
  } catch (err) {
    console.error('[ai-log]', err instanceof Error ? err.name : 'exception');
    return { stored: text, placeholders: false, sha256: null };
  }
}

function metaJson(meta: Record<string, unknown> | undefined): string | null {
  return meta && Object.keys(meta).length > 0 ? JSON.stringify(meta) : null;
}

/**
 * `askStructured`, logged. `refs` name the stored texts the prompt quotes, so
 * the user message is stored with placeholders (see placeholders.ts); `meta`
 * is route detail kept on the row. The answer carries `callId`, the id of the
 * row written (null if writing it failed). What `askStructured` throws is
 * rethrown after the row is written.
 */
export async function askLogged<Output extends z.ZodObject>(
  feature: AiFeature,
  client: Anthropic,
  model: string,
  request: AiRequest<Output>,
  options: AskOptions,
  extra: { refs?: PromptRef[]; meta?: Record<string, unknown> } = {},
): Promise<AiAnswer<Output> & { callId: string | null }> {
  const startedAt = Date.now();
  const base = () => {
    const user = compressedOrRaw(request.user, extra.refs ?? []);
    return {
      ...EMPTY,
      provider: 'anthropic',
      model,
      feature,
      started_at: startedAt,
      duration_ms: Date.now() - startedAt,
      system: request.system,
      user_text: user.stored,
      placeholders: user.placeholders,
      user_text_sha256: user.sha256,
      meta: metaJson(extra.meta),
    } as const;
  };

  let answer: AiAnswer<Output>;
  try {
    answer = await askStructured(client, model, request, options);
  } catch (err) {
    record(() => ({ ...base(), outcome: err instanceof Error ? err.name : 'exception' }));
    throw err;
  }

  const { usage } = answer;
  const callId = record(() => ({
    ...base(),
    outcome: answer.ok ? 'ok' : answer.error,
    response_text: answer.text,
    stop_reason: answer.stopReason,
    input_tokens: usage.input_tokens,
    output_tokens: usage.output_tokens,
    cache_read_tokens: usage.cache_read_input_tokens,
    cache_write_tokens: usage.cache_creation_input_tokens,
    thinking_tokens: usage.thinking_tokens,
    cost_usd: claudeCostUsd(model, usage),
  }));
  return { ...answer, callId };
}

/** `transcribe`, logged. The audio itself is never stored, only its length
 *  and size. `meta` is route detail kept on the row; a failure's status and
 *  error are added to it. `not-configured` writes no row: no request was sent. */
export async function transcribeLogged(
  feature: 'dictation-preview' | 'dictation-final',
  audio: Blob,
  filename: string,
  language: string,
  meta?: Record<string, unknown>,
): Promise<ScribeResult> {
  const startedAt = Date.now();
  const result = await transcribe(audio, filename, language);
  if (!result.ok && result.reason === 'not-configured') return result;
  const durationMs = Date.now() - startedAt;
  const base = {
    ...EMPTY,
    provider: 'elevenlabs',
    model: SCRIBE_MODEL,
    feature,
    started_at: startedAt,
    duration_ms: durationMs,
    audio_bytes: audio.size,
  } as const;

  if (result.ok) {
    record(() => {
      const cost = scribeCost(result.audioMs);
      return {
        ...base,
        outcome: 'ok',
        response_text: result.text,
        audio_ms: result.audioMs,
        credits: cost.credits,
        cost_usd: cost.usd,
        meta: metaJson(meta),
      };
    });
  } else {
    record(() => ({
      ...base,
      outcome: result.reason,
      meta: metaJson({
        ...meta,
        ...(result.status !== undefined && { status: result.status }),
        ...(result.error !== undefined && { error: result.error }),
      }),
    }));
  }
  return result;
}
