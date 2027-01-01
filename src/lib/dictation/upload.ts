// An audio file uploaded into a dictated field: the checks made before it is
// posted. It then goes through the same final post as a dictation, with
// source 'upload' (see useDictation's upload).

import { RECORDING_EXTENSIONS, recordingExtension } from '@/lib/recordings/config';
import { MAX_RECORDING_MS, MAX_UPLOAD_BYTES } from './config';

export type UploadRefusal = 'too-long' | 'too-large' | 'bad-type';

/** The limits as the refusal messages name them: whole minutes, MB and the accepted extensions. */
export const UPLOAD_LIMITS = {
  minutes: MAX_RECORDING_MS / 60_000,
  megabytes: MAX_UPLOAD_BYTES / (1024 * 1024),
  extensions: RECORDING_EXTENSIONS.join(', '),
};

/** readDurationMs gives up after this long. */
const DURATION_READ_TIMEOUT_MS = 5_000;

/**
 * Why a file cannot be uploaded, or null when it can: an extension outside
 * RECORDING_EXTENSIONS, a size over MAX_UPLOAD_BYTES, a length over
 * MAX_RECORDING_MS. A null `durationMs` (unknown) skips the length check.
 */
export function uploadRefusal(file: { name: string; size: number }, durationMs: number | null): UploadRefusal | null {
  if (!recordingExtension(file.name)) return 'bad-type';
  if (file.size > MAX_UPLOAD_BYTES) return 'too-large';
  if (durationMs !== null && durationMs > MAX_RECORDING_MS) return 'too-long';
  return null;
}

/**
 * The file's length from an `<audio>` element's metadata, in milliseconds.
 * Null when the browser cannot read it (an error, a NaN or Infinity
 * duration) or does not within DURATION_READ_TIMEOUT_MS.
 */
export function readDurationMs(file: File): Promise<number | null> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const audio = document.createElement('audio');
    const finish = (ms: number | null) => {
      clearTimeout(timer);
      audio.onloadedmetadata = null;
      audio.onerror = null;
      audio.removeAttribute('src');
      audio.load();
      URL.revokeObjectURL(url);
      resolve(ms);
    };
    const timer = setTimeout(() => finish(null), DURATION_READ_TIMEOUT_MS);
    audio.preload = 'metadata';
    audio.onloadedmetadata = () => finish(Number.isFinite(audio.duration) ? audio.duration * 1000 : null);
    audio.onerror = () => finish(null);
    audio.src = url;
  });
}
