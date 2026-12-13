import { describe, expect, it } from 'vitest';

import { LEVEL_CEILING_DBFS, LEVEL_FLOOR_DBFS } from './config';
import { normalizeLevel, smoothLevel } from './level';

describe('normalizeLevel', () => {
  it('maps silence to 0', () => {
    expect(normalizeLevel(LEVEL_FLOOR_DBFS)).toBe(0);
    expect(normalizeLevel(-80)).toBe(0);
  });

  it('maps the ceiling and anything above it to 1', () => {
    expect(normalizeLevel(LEVEL_CEILING_DBFS)).toBe(1);
    expect(normalizeLevel(0)).toBe(1);
  });

  it('treats -Infinity and NaN as 0', () => {
    expect(normalizeLevel(-Infinity)).toBe(0);
    expect(normalizeLevel(Number.NaN)).toBe(0);
  });

  it('is monotonic between floor and ceiling', () => {
    let last = -1;
    for (let db = LEVEL_FLOOR_DBFS - 5; db <= LEVEL_CEILING_DBFS + 5; db += 1) {
      const level = normalizeLevel(db);
      expect(level).toBeGreaterThanOrEqual(last);
      last = level;
    }
    expect(normalizeLevel((LEVEL_FLOOR_DBFS + LEVEL_CEILING_DBFS) / 2)).toBeCloseTo(0.5);
  });
});

describe('smoothLevel', () => {
  it('rises faster than it falls', () => {
    const up = smoothLevel(0, 1) - 0;
    const down = 1 - smoothLevel(1, 0);
    expect(up).toBeGreaterThan(down);
  });

  it('never overshoots the target and converges', () => {
    let level = 0;
    for (let i = 0; i < 50; i += 1) level = smoothLevel(level, 1);
    expect(level).toBeLessThanOrEqual(1);
    expect(level).toBeCloseTo(1, 3);
    for (let i = 0; i < 100; i += 1) level = smoothLevel(level, 0);
    expect(level).toBeGreaterThanOrEqual(0);
    expect(level).toBeCloseTo(0, 3);
  });

  it('stays put when the target equals the level', () => {
    expect(smoothLevel(0.4, 0.4)).toBe(0.4);
  });
});
