// ElevenLabs Scribe speech-to-text. `fetch` is the only I/O.
//
// Sent: scribe_v2, the language code (DICTATION_LANGUAGE) and audio events
// off, the choice from the comparison in `scripts/stt-compare/`. Nothing else
// is sent, deliberately:
// - enable_logging=false (zero retention) is for enterprise customers only,
//   so ElevenLabs keeps the audio under its own retention;
// - keyterms costs extra; secondary_language_codes and numbers_format are v3
//   only; no_verbatim was not measured; transcript_edit costs 30% more. The
//   Claude step (`src/lib/ai/prompts/transcript.ts`) writes numbers as
//   digits and removes repetitions instead;
// - speaker diarization, multichannel, entity detection and redaction,
//   timestamps, extra formats and webhooks: one speaker, one channel, only
//   the text, a short synchronous answer.

import { env } from '@/env';
import { SCRIBE_TIMEOUT_MS } from './config';

const SCRIBE_URL = 'https://api.elevenlabs.io/v1/speech-to-text';
export const SCRIBE_MODEL = 'scribe_v2';

export type ScribeResult =
  /** `audioMs`: the audio's length as Scribe reports it, null when it does not. */
  | { ok: true; text: string; audioMs: number | null }
  /** `error`: the name of what the request threw (e.g. 'TimeoutError'), or
   *  'exception' for a non-Error; never its message. */
  | { ok: false; reason: 'not-configured' | 'quota' | 'failed'; status?: number; error?: string };

// An account out of credits is expected to answer HTTP 401 with a body whose
// detail.status is "quota_exceeded" (a bad key: "invalid_api_key"); see
// https://help.elevenlabs.io/hc/en-us/articles/19572237925521-API-Error-Code-400-or-401-API-Key
// Their API error pages could not be fetched, so this is not confirmed there.
// 402 and 429 are accepted as well as guesses. A status in this list counts as
// quota only with a body that mentions "quota" or "credit"; any other status is
// a plain failure.
const QUOTA_STATUSES = [401, 402, 429];
const QUOTA_BODY = /quota|credit/i;

export async function transcribe(audio: Blob, filename: string, language: string): Promise<ScribeResult> {
  const key = env.ELEVENLABS_API_KEY;
  if (!key) return { ok: false, reason: 'not-configured' };

  const form = new FormData();
  form.append('file', audio, filename);
  form.append('model_id', SCRIBE_MODEL);
  form.append('language_code', language);
  form.append('tag_audio_events', 'false');

  try {
    const res = await fetch(SCRIBE_URL, {
      method: 'POST',
      headers: { 'xi-api-key': key },
      body: form,
      signal: AbortSignal.timeout(SCRIBE_TIMEOUT_MS),
    });
    if (!res.ok) {
      const body = await res.text().catch(() => '');
      if (QUOTA_STATUSES.includes(res.status) && QUOTA_BODY.test(body)) return { ok: false, reason: 'quota', status: res.status };
      return { ok: false, reason: 'failed', status: res.status };
    }
    const json = (await res.json()) as { text?: unknown; audio_duration_secs?: unknown };
    if (typeof json.text !== 'string') return { ok: false, reason: 'failed', status: res.status };
    const secs = json.audio_duration_secs;
    const audioMs = typeof secs === 'number' && Number.isFinite(secs) ? Math.round(secs * 1000) : null;
    return { ok: true, text: json.text, audioMs };
  } catch (err) {
    return { ok: false, reason: 'failed', error: err instanceof Error ? err.name : 'exception' };
  }
}
