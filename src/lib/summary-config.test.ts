import { describe, expect, it } from 'vitest';
import {
  SUMMARY_GAP_DAYS_DEFAULT,
  firstUncoveredDay,
  getDefaultSummaryPeriod,
  inclusiveDayCount,
} from './summary-config';

describe('inclusiveDayCount', () => {
  it('counts both ends, across the DST change too', () => {
    expect(inclusiveDayCount('2026-05-01', '2026-05-01')).toBe(1);
    expect(inclusiveDayCount('2026-03-28', '2026-03-30')).toBe(3);
  });
});

describe('getDefaultSummaryPeriod', () => {
  it('covers the silence: the day after the last entry through yesterday', () => {
    expect(getDefaultSummaryPeriod('2026-05-01', '2026-05-10')).toEqual({
      from: '2026-05-02',
      to: '2026-05-09',
    });
  });

  it('falls back to the default window without any daily entry', () => {
    expect(getDefaultSummaryPeriod(null, '2026-05-10')).toEqual({
      from: `2026-05-${String(10 - SUMMARY_GAP_DAYS_DEFAULT).padStart(2, '0')}`,
      to: '2026-05-09',
    });
  });

  it('clamps to one day when the last entry was today', () => {
    expect(getDefaultSummaryPeriod('2026-05-10', '2026-05-10')).toEqual({
      from: '2026-05-09',
      to: '2026-05-09',
    });
  });
});

describe('firstUncoveredDay', () => {
  it('skips past summaries covering the head of the window', () => {
    expect(
      firstUncoveredDay('2026-05-01', '2026-05-10', [
        { period_start: '2026-05-04', entry_date: '2026-05-06' },
        { period_start: '2026-04-28', entry_date: '2026-05-03' },
      ]),
    ).toBe('2026-05-07');
  });

  it('returns null when the whole window is covered', () => {
    expect(
      firstUncoveredDay('2026-05-01', '2026-05-10', [
        { period_start: '2026-04-30', entry_date: '2026-05-10' },
      ]),
    ).toBeNull();
  });

  it('leaves an island in the middle inside the offered range', () => {
    expect(
      firstUncoveredDay('2026-05-01', '2026-05-10', [
        { period_start: '2026-05-04', entry_date: '2026-05-06' },
      ]),
    ).toBe('2026-05-01');
  });
});
