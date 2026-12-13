// The one way the AI routes answer: the route builds its request (see
// `ask.ts`), and the call, its AI log row and the failure responses are the
// same for all three.

import { NextResponse } from 'next/server';
import type { z } from 'zod';
import type { Dictionary } from '@/i18n/dictionary';
import { getAnthropicClient } from '@/lib/ai/anthropic';
import type { AiRequest } from '@/lib/ai/ask';
import { askOptionsFor, QUESTIONS_MODEL } from '@/lib/ai/model-config';
import { askLogged, type AiFeature } from '@/lib/ai-log/logged';
import type { PromptRef } from '@/lib/ai-log/placeholders';

/**
 * Sends `request` and answers the HTTP request with the validated answer.
 *
 * Failures map to the same responses on every route: an answer that is not
 * one the request accepts is a 502 (the model answered, but not usefully), a
 * thrown call is a 500. Every call writes one `ai_calls` row under `feature`
 * (see `askLogged`): `refs` name the stored texts the prompt quotes, `meta`
 * is route detail kept on the row.
 */
export async function respondWithAnswer<Output extends z.ZodObject>(options: {
  feature: AiFeature;
  d: Dictionary;
  request: AiRequest<Output>;
  refs?: PromptRef[];
  meta?: Record<string, unknown>;
}): Promise<NextResponse> {
  const { feature, d } = options;
  const logTag = `[ai/${feature}]`;

  try {
    const answer = await askLogged(
      feature,
      getAnthropicClient(),
      QUESTIONS_MODEL,
      options.request,
      askOptionsFor(options.request),
      { refs: options.refs, meta: options.meta },
    );
    if (!answer.ok) {
      // Not answer.detail: on a failed answer it is the model's text, which is
      // built from journal entries and the profile.
      console.error(logTag, answer.error, answer.stopReason);
      return NextResponse.json({ error: d.errors.api.aiBadResponse }, { status: 502 });
    }
    return NextResponse.json(answer.data);
  } catch (err) {
    // Name only: an SDK error can carry the request body (entries, profile).
    console.error(logTag, err instanceof Error ? err.name : 'exception');
    return NextResponse.json({ error: d.errors.api.internalError }, { status: 500 });
  }
}
