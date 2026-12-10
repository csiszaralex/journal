import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createEntry, getGapInfo, getLongestStreak, softDeleteEntry } from './entries';

// Each test file has its own in-memory database (see vitest.config.ts), so the
// entries made here start from empty and only see each other.

function daily(entry_date: string) {
  return createEntry({ entry_date, text: `Kitalalt szoveg ${entry_date}.` });
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
});

afterEach(() => {
  vi.useRealTimers();
});

describe('getLongestStreak and getGapInfo', () => {
  it('report nothing before the first entry', () => {
    vi.setSystemTime(new Date('2026-04-02T10:00:00Z'));
    expect(getLongestStreak()).toBe(0);
    expect(getGapInfo()).toEqual({ lastDailyDate: null, gapDays: 0 });
  });

  it('count consecutive days across the spring DST change', () => {
    vi.setSystemTime(new Date('2026-04-02T10:00:00Z'));
    // 2026-03-29 is 23 hours long in Budapest.
    for (const day of ['2026-03-27', '2026-03-28', '2026-03-29', '2026-03-30', '2026-03-31']) {
      daily(day);
    }
    expect(getLongestStreak()).toBe(5);
    expect(getGapInfo()).toEqual({ lastDailyDate: '2026-03-31', gapDays: 2 });
  });

  it('break the streak on a missing day and ignore summaries and deleted entries', () => {
    vi.setSystemTime(new Date('2026-04-02T10:00:00Z'));
    daily('2026-03-20');
    daily('2026-03-21');
    createEntry({
      entry_date: '2026-04-01',
      kind: 'summary',
      period_start: '2026-03-25',
      text: 'Kitalalt osszefoglalo.',
    });
    softDeleteEntry(daily('2026-04-02').id);
    expect(getLongestStreak()).toBe(5);
    expect(getGapInfo()).toEqual({ lastDailyDate: '2026-03-31', gapDays: 2 });
  });

  it('count the gap from the journal day, so 01:00 still belongs to yesterday', () => {
    // 2026-04-03 01:00 in Budapest (UTC+2) is still the journal day 04-02.
    vi.setSystemTime(new Date('2026-04-02T23:00:00Z'));
    expect(getGapInfo()).toEqual({ lastDailyDate: '2026-03-31', gapDays: 2 });
  });
});
