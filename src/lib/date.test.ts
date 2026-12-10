import { describe, expect, it } from 'vitest';
import {
  JOURNAL_DAY_START_HOUR,
  dayInAppTZ,
  isISODay,
  isISOMonth,
  journalDayOf,
  shiftDaysISO,
} from './date';

describe('journalDayOf', () => {
  it('starts the journal day at JOURNAL_DAY_START_HOUR in Budapest, winter (UTC+1)', () => {
    expect(JOURNAL_DAY_START_HOUR).toBe(4);
    expect(journalDayOf(new Date('2026-12-10T02:59:00Z'))).toBe('2026-12-09');
    expect(journalDayOf(new Date('2026-12-10T03:00:00Z'))).toBe('2026-12-10');
  });

  it('follows daylight saving time, summer (UTC+2)', () => {
    expect(journalDayOf(new Date('2026-07-10T01:59:00Z'))).toBe('2026-07-09');
    expect(journalDayOf(new Date('2026-07-10T02:00:00Z'))).toBe('2026-07-10');
  });

  it('keeps a half past midnight entry on the evening it belongs to', () => {
    expect(dayInAppTZ(new Date('2026-12-09T23:30:00Z'))).toBe('2026-12-10');
    expect(journalDayOf(new Date('2026-12-09T23:30:00Z'))).toBe('2026-12-09');
  });

  it('rolls back across a month and a year boundary', () => {
    expect(journalDayOf(new Date('2027-01-01T01:00:00Z'))).toBe('2026-12-31');
  });
});

describe('shiftDaysISO', () => {
  it('counts calendar days across the DST change', () => {
    expect(shiftDaysISO('2026-03-28', 2)).toBe('2026-03-30');
    expect(shiftDaysISO('2026-10-26', -2)).toBe('2026-10-24');
  });
});

describe('isISODay and isISOMonth', () => {
  it('accepts only real days and months', () => {
    expect(isISODay('2026-02-28')).toBe(true);
    expect(isISODay('2026-02-30')).toBe(false);
    expect(isISODay('2026-13-01')).toBe(false);
    expect(isISODay('foo')).toBe(false);
    expect(isISODay(undefined)).toBe(false);
    expect(isISOMonth('2026-12')).toBe(true);
    expect(isISOMonth('2026-13')).toBe(false);
  });
});
