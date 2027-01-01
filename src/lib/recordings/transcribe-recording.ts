// Transcribes a kept recording: Scribe on the stored file, then the Claude
// correction when it is switched on, then the result onto the row. Shared by
// POST /api/transcribe (mode=final) and the later re-transcription. Server only.

import { readFileSync } from 'node:fs';
import { getRecording, setTranscript } from '@/db/queries/recordings';
import { getBooleanSetting } from '@/db/queries/settings';
import { getAnthropicClient } from '@/lib/ai/anthropic';
import { askOptionsFor, QUESTIONS_MODEL } from '@/lib/ai/model-config';
import { transcriptCorrectionRequest } from '@/lib/ai/prompts/transcript';
import { askLogged, transcribeLogged } from '@/lib/ai-log/logged';
import { CORRECTION_TIMEOUT_MS, DICTATION_CORRECTION, DICTATION_LANGUAGE } from '@/lib/dictation/config';
import { audioExists, audioPath, AUDIO_DIR } from './store';
import type { TranscribeFailure } from './transcribe-failure';

export type TranscribeOutcome =
  | { ok: true; text: string; corrected: boolean }
  /** `missing`: no row with this id, or its file is gone. */
  | { ok: false; reason: TranscribeFailure };

/**
 * The corrected text, or null when the step is skipped, fails or runs past
 * CORRECTION_TIMEOUT_MS: the raw transcript is still worth returning, so a
 * Claude failure never fails the request. No retry, so the deadline is the
 * whole wait: the user waits behind a locked field meanwhile. The call's own
 * `dictation-correction` row records whether it succeeded.
 */
async function correct(raw: string): Promise<string | null> {
  const request = transcriptCorrectionRequest(raw);
  try {
    const answer = await askLogged('dictation-correction', getAnthropicClient(), QUESTIONS_MODEL, request, {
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
 * Transcribes recording `id` from its stored file and writes the result to
 * `target` (see setTranscript: `transcript` keeps the first one). The Scribe
 * call is logged as `dictation-final` with `{ recordingId, target }` in its
 * meta. An empty transcript skips the correction.
 */
export async function transcribeRecording(
  id: string,
  target: 'transcript' | 'retranscript',
): Promise<TranscribeOutcome> {
  const rec = getRecording(id);
  if (!rec || !audioExists(AUDIO_DIR, rec.id, rec.ext)) return { ok: false, reason: 'missing' };

  const audio = new Blob([readFileSync(audioPath(AUDIO_DIR, rec.id, rec.ext))], { type: rec.mime });
  const result = await transcribeLogged('dictation-final', audio, `${rec.id}.${rec.ext}`, DICTATION_LANGUAGE, {
    recordingId: id,
    target,
  });
  if (!result.ok) return { ok: false, reason: result.reason };

  const raw = result.text;
  const fixed = raw !== '' && getBooleanSetting(DICTATION_CORRECTION) ? await correct(raw) : null;
  const text = fixed ?? raw;
  const corrected = fixed !== null;
  setTranscript(id, { text, corrected, audioMs: result.audioMs }, target);
  return { ok: true, text, corrected };
}
