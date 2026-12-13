export const dynamic = 'force-dynamic';

import { logAudit } from '@/db/queries/audit';
import { getBooleanSetting } from '@/db/queries/settings';
import { getDict } from '@/i18n/request';
import { getAnthropicClient } from '@/lib/ai/anthropic';
import { askStructured } from '@/lib/ai/ask';
import { askOptionsFor, QUESTIONS_MODEL } from '@/lib/ai/model-config';
import { transcriptCorrectionRequest } from '@/lib/ai/prompts/transcript';
import { withSession } from '@/lib/api-route';
import { CORRECTION_TIMEOUT_MS, DICTATION_CORRECTION, DICTATION_LANGUAGE, MAX_UPLOAD_BYTES } from '@/lib/dictation/config';
import { transcribe } from '@/lib/dictation/scribe';
import { limitDictation } from '@/lib/rate-limit';
import { NextResponse } from 'next/server';

/**
 * What a multipart body adds to the file inside it (boundaries, part headers
 * and the mode field), so a Content-Length slightly over MAX_UPLOAD_BYTES can
 * still hold a file that is within it.
 */
const MULTIPART_OVERHEAD_BYTES = 64 * 1024;

/**
 * The corrected text, or null when the step is skipped, fails or runs past
 * CORRECTION_TIMEOUT_MS: the raw transcript is still worth returning, so a
 * Claude failure never fails the request. No retry, so the deadline is the
 * whole wait: the user waits behind a locked field meanwhile.
 */
async function correct(raw: string): Promise<string | null> {
  const request = transcriptCorrectionRequest(raw);
  try {
    const answer = await askStructured(getAnthropicClient(), QUESTIONS_MODEL, request, {
      ...askOptionsFor(request),
      requestOptions: { signal: AbortSignal.timeout(CORRECTION_TIMEOUT_MS), maxRetries: 0 },
    });
    if (answer.ok) return answer.data.text;
    // Not answer.detail: on a failed answer it is the model's text, which is
    // the dictated journal entry.
    console.error('[dictation/correct]', answer.error, answer.stopReason);
  } catch (err) {
    // Name only: an SDK error can carry the request body.
    console.error('[dictation/correct]', err instanceof Error ? err.name : 'exception');
  }
  return null;
}

/**
 * A session check for the recorder: 204 when signed in, 401 (from
 * withSession) when not. The browser asks before opening the microphone, so it
 * never records something that could only be lost to a sign-in. No throttle:
 * it costs no transcription.
 */
export const GET = withSession(async () => new Response(null, { status: 204 }));

export const POST = withSession(
  async (req) => {
    const d = await getDict();
    const invalid = () => NextResponse.json({ error: d.errors.api.invalidRequestBody }, { status: 400 });

    const tooLarge = (mode: string | null, bytes: number) => {
      logAudit('dictation.transcribe', { mode, bytes, success: false, reason: 'too-large' });
      return NextResponse.json({ error: d.errors.api.dictationTooLarge }, { status: 413 });
    };

    // Refuse by the declared length before reading the body; the file's own
    // size is checked below too, since Content-Length can be absent.
    const declared = Number(req.headers.get('content-length'));
    if (declared > MAX_UPLOAD_BYTES + MULTIPART_OVERHEAD_BYTES) return tooLarge(null, declared);

    let form: FormData;
    try {
      form = await req.formData();
    } catch {
      return invalid();
    }
    const file = form.get('file');
    const mode = form.get('mode');
    if (!(file instanceof File) || (mode !== 'preview' && mode !== 'final')) return invalid();
    if (file.size > MAX_UPLOAD_BYTES) return tooLarge(mode, file.size);

    const bytes = file.size;
    const result = await transcribe(file, file.name || 'recording.webm', DICTATION_LANGUAGE);
    if (!result.ok) {
      logAudit('dictation.transcribe', {
        mode,
        bytes,
        success: false,
        reason: result.reason,
        status: result.status,
      });
      const failure = {
        'not-configured': { message: d.errors.api.dictationNotConfigured, status: 503 },
        quota: { message: d.errors.api.dictationQuota, status: 503 },
        failed: { message: d.errors.api.dictationFailed, status: 502 },
      }[result.reason];
      return NextResponse.json({ error: failure.message }, { status: failure.status });
    }

    const raw = result.text;
    const wanted = mode === 'final' && raw !== '' && getBooleanSetting(DICTATION_CORRECTION);
    const fixed = wanted ? await correct(raw) : null;
    const text = fixed ?? raw;
    const corrected = fixed !== null;

    // A preview runs every few seconds while speaking: only its failures are
    // worth a line (above), or the log would be mostly previews.
    if (mode === 'final') logAudit('dictation.transcribe', { mode, bytes, success: true, corrected, chars: text.length });
    return NextResponse.json({ text, corrected });
  },
  { multipart: true, limit: limitDictation, limitMessage: (d) => d.errors.api.tooFast },
);
