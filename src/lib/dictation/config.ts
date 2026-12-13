// Shared config for dictation: setting keys and limits. Kept free of server/DB
// imports so the browser recorder and the settings UI can import it.

import type { BooleanSetting } from '@/lib/boolean-setting';

/** Run the transcript through Claude to fix punctuation, misheard words and so on. */
export const DICTATION_CORRECTION: BooleanSetting = { key: 'dictation_correction', default: true };

/** Show the raw transcript of each chunk while dictating. */
export const DICTATION_PREVIEW: BooleanSetting = { key: 'dictation_preview', default: true };

/** A recording stops by itself after this long. */
export const MAX_RECORDING_MS = 600_000;

/** The largest audio upload the transcribe route accepts. */
export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;

/**
 * The bitrate both browser recorders ask for. At 64 kbit/s a full
 * MAX_RECORDING_MS (600 s) is 64_000 × 600 / 8 = 4_800_000 bytes, about 4.8 MB,
 * under MAX_UPLOAD_BYTES (10_485_760). Browsers treat it as a hint; the
 * recorder still checks the blob's size before uploading.
 */
export const AUDIO_BITS_PER_SECOND = 64_000;

/** Silence at least this long counts as a pause. */
export const PAUSE_MIN_MS = 700;

/** A chunk is not cut before it is this long. */
export const CHUNK_MIN_MS = 5_000;

/** Below this level (dBFS) the input counts as silence. */
export const SILENCE_DBFS = -35;
