// Decides when to cut a preview chunk out of a live recording: at a pause in
// the speech, but not before the chunk is long enough. Pure and free of
// browser APIs, so the recorder feeds it levels and it is easy to test.

import { CHUNK_MIN_MS, PAUSE_MIN_MS, SILENCE_DBFS } from './config';

export interface PauseDetector {
  /**
   * Feed the current input level (dBFS) with a timestamp in ms, about every
   * 50 ms. Returns true exactly once per cut.
   */
  feed(atMs: number, levelDbfs: number): boolean;
}

export function createPauseDetector(): PauseDetector {
  // The chunk clock starts at the first feed, and restarts at every cut.
  let chunkStartMs: number | null = null;
  // When the current run of silence began (its first silent feed), or null.
  let silenceStartMs: number | null = null;
  // False after a cut until speech is heard again, so one long silence cuts once.
  let armed = true;

  return {
    feed(atMs, levelDbfs) {
      chunkStartMs ??= atMs;

      if (levelDbfs >= SILENCE_DBFS) {
        silenceStartMs = null;
        armed = true;
        return false;
      }

      silenceStartMs ??= atMs;
      if (!armed) return false;
      if (atMs - silenceStartMs < PAUSE_MIN_MS) return false;
      if (atMs - chunkStartMs < CHUNK_MIN_MS) return false;

      chunkStartMs = atMs;
      armed = false;
      return true;
    },
  };
}
