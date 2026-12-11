import { describe, expect, it } from 'vitest';
import { currentStreak, longestStreak } from './streak';

const TODAY = '2026-04-10';

describe('currentStreak', () => {
  it('is 0 with nothing written', () => {
    expect(currentStreak([], TODAY)).toBe(0);
  });

  it('counts a run ending today, or yesterday while today is still open', () => {
    expect(currentStreak(['2026-04-10', '2026-04-09', '2026-04-08'], TODAY)).toBe(3);
    expect(currentStreak(['2026-04-09', '2026-04-08'], TODAY)).toBe(2);
  });

  it('survives a single missed day, inside the run or just before today', () => {
    // 04-07 missed inside the run.
    expect(currentStreak(['2026-04-10', '2026-04-08', '2026-04-06'], TODAY)).toBe(3);
    // 04-09 missed, today not written yet.
    expect(currentStreak(['2026-04-08', '2026-04-07'], TODAY)).toBe(2);
  });

  it('ends on two missed days in a row', () => {
    // 04-08 and 04-09 missed.
    expect(currentStreak(['2026-04-07', '2026-04-06'], TODAY)).toBe(0);
    // 04-06 and 04-07 missed: the run starts again on 04-08.
    expect(currentStreak(['2026-04-09', '2026-04-08', '2026-04-05', '2026-04-04'], TODAY)).toBe(2);
  });

  it('counts days written, not days covered', () => {
    expect(currentStreak(['2026-04-10', '2026-04-08', '2026-04-06', '2026-04-04'], TODAY)).toBe(4);
  });
});

describe('longestStreak', () => {
  it('is 0 with nothing written', () => {
    expect(longestStreak([])).toBe(0);
  });

  it('joins runs across one missed day and splits them on two', () => {
    const dates = [
      '2026-03-01',
      '2026-03-02',
      // 03-03 missed: same run.
      '2026-03-04',
      // 03-05 and 03-06 missed: a new run.
      '2026-03-07',
      '2026-03-08',
    ];
    expect(longestStreak(dates)).toBe(3);
  });

  it('crosses a month end', () => {
    expect(longestStreak(['2026-03-30', '2026-03-31', '2026-04-02'])).toBe(3);
  });
});
