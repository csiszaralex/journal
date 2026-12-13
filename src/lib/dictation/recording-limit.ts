// How long one recording may run. Pure, so it can be tested without a browser.

import { MAX_RECORDING_MS, MAX_UPLOAD_BYTES } from './config';

/**
 * The share of MAX_UPLOAD_BYTES the audio is planned to fill: the encoders
 * vary their bitrate around the target, and the container adds a little.
 */
const UPLOAD_HEADROOM = 0.9;

/**
 * When a recording stops by itself: MAX_RECORDING_MS, or earlier when the
 * recorder's bitrate would fill the upload limit sooner. `bitsPerSecond` is
 * what the MediaRecorder reports after construction (AUDIO_BITS_PER_SECOND is
 * only a hint to the browser); a missing or unusable value leaves the cap.
 */
export function recordingLimitMs(bitsPerSecond: number | undefined): number {
  if (bitsPerSecond === undefined || !Number.isFinite(bitsPerSecond) || bitsPerSecond <= 0) return MAX_RECORDING_MS;
  const fillsUploadMs = Math.floor(((MAX_UPLOAD_BYTES * UPLOAD_HEADROOM * 8) / bitsPerSecond) * 1000);
  return Math.min(MAX_RECORDING_MS, fillsUploadMs);
}
