import { describe, expect, it } from 'vitest';

import { CHUNK_MIN_MS, PAUSE_MIN_MS } from './config';
import { createPauseDetector } from './pauses';

const STEP = 50;
const SPEECH = -20;
const SILENCE = -60;

/** Feeds a constant level from `fromMs` (inclusive) to `toMs` (exclusive); returns the times that cut. */
function run(
  detector: ReturnType<typeof createPauseDetector>,
  fromMs: number,
  toMs: number,
  level: number,
): number[] {
  const cuts: number[] = [];
  for (let t = fromMs; t < toMs; t += STEP) {
    if (detector.feed(t, level)) cuts.push(t);
  }
  return cuts;
}

describe('createPauseDetector', () => {
  it('no cut before 5 s', () => {
    const d = createPauseDetector();
    expect(run(d, 0, 4000, SPEECH)).toEqual([]);
    expect(run(d, 4000, 5000, SILENCE)).toEqual([]);
  });

  it('cut at the pause, once only, even as silence continues', () => {
    const d = createPauseDetector();
    expect(run(d, 0, 6000, SPEECH)).toEqual([]);
    expect(run(d, 6000, 9000, SILENCE)).toEqual([6000 + PAUSE_MIN_MS]);
  });

  it('short pause: no cut', () => {
    const d = createPauseDetector();
    expect(run(d, 0, 6000, SPEECH)).toEqual([]);
    expect(run(d, 6000, 6500, SILENCE)).toEqual([]);
    expect(run(d, 6500, 8000, SPEECH)).toEqual([]);
  });

  it('second chunk: the next cut needs another 5 s from the cut', () => {
    const d = createPauseDetector();
    run(d, 0, 6000, SPEECH);
    const cutAt = 6000 + PAUSE_MIN_MS;
    expect(run(d, 6000, 6800, SILENCE)).toEqual([cutAt]);
    // speech, then a pause only 3 s after the cut: too early
    expect(run(d, 6800, 9000, SPEECH)).toEqual([]);
    expect(run(d, 9000, 9900, SILENCE)).toEqual([]);
    // speech again, then a pause after 5 s since the cut
    expect(run(d, 9900, 12000, SPEECH)).toEqual([]);
    const cuts = run(d, 12000, 13000, SILENCE);
    expect(cuts).toEqual([12000 + PAUSE_MIN_MS]);
    expect(cuts[0] - cutAt).toBeGreaterThanOrEqual(CHUNK_MIN_MS);
  });

  it('continued silence after a cut never cuts again', () => {
    const d = createPauseDetector();
    run(d, 0, 6000, SPEECH);
    expect(run(d, 6000, 7000, SILENCE)).toHaveLength(1);
    expect(run(d, 7000, 30000, SILENCE)).toEqual([]);
  });

  it('a level exactly at the threshold is not silence', () => {
    const d = createPauseDetector();
    run(d, 0, 6000, SPEECH);
    expect(run(d, 6000, 8000, -35)).toEqual([]);
  });
});
