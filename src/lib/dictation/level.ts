// Pure mapping and smoothing for the input level. The hook samples the level
// in dBFS; the waveform strip (DictationButton's Waveform) wants a steady 0..1.

import { LEVEL_ATTACK, LEVEL_CEILING_DBFS, LEVEL_FLOOR_DBFS, LEVEL_RELEASE } from './config';

/** Maps dBFS linearly onto 0..1 between LEVEL_FLOOR_DBFS and LEVEL_CEILING_DBFS, clamped. -Infinity (and NaN) is 0. */
export function normalizeLevel(dbfs: number): number {
  if (!(dbfs > LEVEL_FLOOR_DBFS)) return 0;
  if (dbfs >= LEVEL_CEILING_DBFS) return 1;
  return (dbfs - LEVEL_FLOOR_DBFS) / (LEVEL_CEILING_DBFS - LEVEL_FLOOR_DBFS);
}

/** One smoothing step toward `target`: LEVEL_ATTACK when rising, the slower LEVEL_RELEASE when falling. */
export function smoothLevel(previous: number, target: number): number {
  const rate = target > previous ? LEVEL_ATTACK : LEVEL_RELEASE;
  return previous + (target - previous) * rate;
}
