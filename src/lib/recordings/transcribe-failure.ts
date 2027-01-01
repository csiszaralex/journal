// The message a failed transcription shows, shared by POST /api/transcribe and
// the recordings page. Kept free of server imports so the browser can use it.

import type { Dictionary } from '@/i18n/dictionary';

/** What a failed TranscribeOutcome (transcribe-recording.ts) reports. */
export type TranscribeFailure = 'missing' | 'not-configured' | 'quota' | 'failed';

export function transcribeFailureMessage(api: Dictionary['errors']['api'], reason: TranscribeFailure): string {
  return {
    missing: api.recordingMissing,
    'not-configured': api.dictationNotConfigured,
    quota: api.dictationQuota,
    failed: api.dictationFailed,
  }[reason];
}
