// Shared config for dictation: setting keys and limits. Kept free of server/DB
// imports so the browser recorder and the settings UI can import it.

import type { BooleanSetting } from '@/lib/boolean-setting';
import type { ChoiceSetting } from '@/lib/choice-setting';

/** Run the transcript through Claude to fix punctuation, misheard words and so on. */
export const DICTATION_CORRECTION: BooleanSetting = { key: 'dictation_correction', default: true };

export type PreviewMode = 'always' | 'computers' | 'never';

/**
 * Where the raw transcript of each chunk is shown while dictating. The chunks
 * are transcribed on top of the full recording, so the default leaves them off
 * on touch devices. The key used to hold an on/off value ('1' or '0').
 */
export const DICTATION_PREVIEW: ChoiceSetting<PreviewMode> = {
  key: 'dictation_preview',
  default: 'computers',
  values: ['always', 'computers', 'never'],
  legacy: { '1': 'computers', '0': 'never' },
};

/** Whether this device gets the preview; a coarse pointer counts as not a computer. */
export function previewOn(mode: PreviewMode, coarsePointer: boolean): boolean {
  return mode === 'always' || (mode === 'computers' && !coarsePointer);
}

/**
 * The language Scribe is told the speech is in, whatever the UI language. The
 * owner dictates Hungarian with English words mixed in, and the comparison in
 * `scripts/stt-compare/` that chose Scribe was measured with `hu`.
 */
export const DICTATION_LANGUAGE = 'hu';

/** A recording stops by itself after this long at the latest (see recordingLimitMs). */
export const MAX_RECORDING_MS = 600_000;

/** The largest audio upload the transcribe route accepts. */
export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;

/**
 * The bitrate both browser recorders ask for. At 64 kbit/s a full
 * MAX_RECORDING_MS (600 s) is 64_000 × 600 / 8 = 4_800_000 bytes, about 4.8 MB,
 * under MAX_UPLOAD_BYTES (10_485_760). Browsers treat it as a hint, so the
 * recorder reads back the bitrate it got and stops earlier if that would fill
 * the limit (recordingLimitMs), and still checks the blob's size before
 * uploading.
 */
export const AUDIO_BITS_PER_SECOND = 64_000;

/** A Scribe transcription that takes longer than this is given up on. */
export const SCRIBE_TIMEOUT_MS = 120_000;

/**
 * The Claude correction gets this long, with no retry; past it the raw
 * transcript is returned (`corrected: false`), as for any other failure.
 */
export const CORRECTION_TIMEOUT_MS = 45_000;

/** Room for the upload and the answer around the two steps above. */
const FINAL_POST_MARGIN_MS = 30_000;

/**
 * The browser gives up on the final post after this long and keeps the
 * recording for retry: longer than the server can take (Scribe, then the
 * correction), so it only fires on a stalled connection.
 */
export const FINAL_POST_TIMEOUT_MS = SCRIBE_TIMEOUT_MS + CORRECTION_TIMEOUT_MS + FINAL_POST_MARGIN_MS;

/** Silence at least this long counts as a pause. */
export const PAUSE_MIN_MS = 700;

/** A chunk is not cut before it is this long. */
export const CHUNK_MIN_MS = 5_000;

/** Below this level (dBFS) the input counts as silence. */
export const SILENCE_DBFS = -35;

/**
 * The level meter (the waveform strip while recording) maps dBFS to 0..1 between these
 * two. The floor is SILENCE_DBFS: what the pause detector calls silence is
 * where the bars are at their minimum, so the two never disagree about "quiet".
 */
export const LEVEL_FLOOR_DBFS = SILENCE_DBFS;

/** At or above this level (dBFS) a bar is at full height. Close speech sits well under 0 dBFS, so the top is lower than that. */
export const LEVEL_CEILING_DBFS = -15;

/** Smoothing per level sample: the share of the distance to a louder target that is covered (fast attack). */
export const LEVEL_ATTACK = 0.6;

/** Smoothing per level sample: the share of the distance to a quieter target that is covered (slower release). */
export const LEVEL_RELEASE = 0.15;

/**
 * After the user's stop tap the full recorder keeps running this long, so the
 * end of the last word is not cut off. Below PAUSE_MIN_MS so stopping does not
 * feel slow. The automatic stop (recordingLimitMs) gets no tail.
 */
export const STOP_TAIL_MS = 600;
