// The one way the AI routes answer: the route builds its request (see
// `ask.ts`), and the call, the failure responses and the audit line are the
// same for all three.

import { NextResponse } from 'next/server';
import type { z } from 'zod';
import { logAudit } from '@/db/queries/audit';
import type { Dictionary } from '@/i18n/dictionary';
import { getAnthropicClient } from '@/lib/ai/anthropic';
import { askStructured, type AiRequest } from '@/lib/ai/ask';
import { askOptionsFor, QUESTIONS_MODEL } from '@/lib/ai/model-config';

type AiAuditEvent = 'ai.emotions' | 'ai.questions' | 'ai.profile-questions';

/**
 * Sends `request` and answers the HTTP request with the validated answer.
 *
 * Failures map to the same responses on every route: an answer that is not
 * one the request accepts is a 502 (the model answered, but not usefully), a
 * thrown call is a 500. Each outcome writes one `event` audit line; `audit`
 * adds route detail to all of them, `successAudit` to the successful one.
 */
export async function respondWithAnswer<Output extends z.ZodObject>(options: {
  event: AiAuditEvent;
  d: Dictionary;
  request: AiRequest<Output>;
  audit?: Record<string, unknown>;
  successAudit?: Record<string, unknown>;
}): Promise<NextResponse> {
  const { event, d } = options;
  const logTag = `[${event.replace('.', '/')}]`;
  const base = { model: QUESTIONS_MODEL, ...options.audit };

  try {
    const answer = await askStructured(
      getAnthropicClient(),
      QUESTIONS_MODEL,
      options.request,
      askOptionsFor(options.request),
    );
    if (!answer.ok) {
      // Not answer.detail: on a failed answer it is the model's text, which is
      // built from journal entries and the profile.
      console.error(logTag, answer.error, answer.stopReason);
      logAudit(event, { ...base, success: false, error: answer.error });
      return NextResponse.json({ error: d.errors.api.aiBadResponse }, { status: 502 });
    }

    logAudit(event, {
      ...base,
      ...answer.usage,
      ...options.successAudit,
      success: true,
    });
    return NextResponse.json(answer.data);
  } catch (err) {
    // Name only: an SDK error can carry the request body (entries, profile).
    console.error(logTag, err instanceof Error ? err.name : 'exception');
    logAudit(event, { ...base, success: false, error: 'exception' });
    return NextResponse.json({ error: d.errors.api.internalError }, { status: 500 });
  }
}
