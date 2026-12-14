import { describe, expect, it } from 'vitest';
import {
  JOURNAL_DAY_START_HOUR,
  dayInAppTZ,
  daysBetweenISO,
  isISODay,
  isISOMonth,
  journalDayOf,
  monthInAppTZ,
  monthRangeISO,
  monthStartInAppTZ,
  shiftDaysISO,
  shiftMonthISO,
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

describe('daysBetweenISO', () => {
  it('counts calendar days, whichever way the clocks moved in between', () => {
    expect(daysBetweenISO('2026-03-28', '2026-03-30')).toBe(2);
    expect(daysBetweenISO('2026-10-24', '2026-10-26')).toBe(2);
    expect(daysBetweenISO('2026-05-01', '2026-05-01')).toBe(0);
    expect(daysBetweenISO('2026-05-02', '2026-05-01')).toBe(-1);
    expect(daysBetweenISO('2026-12-31', '2027-01-01')).toBe(1);
  });
});

describe('monthRangeISO', () => {
  it('gives the first and last day of a month', () => {
    expect(monthRangeISO('2026-02')).toEqual({ from: '2026-02-01', to: '2026-02-28' });
    expect(monthRangeISO('2028-02')).toEqual({ from: '2028-02-01', to: '2028-02-29' });
    expect(monthRangeISO('2026-12')).toEqual({ from: '2026-12-01', to: '2026-12-31' });
  });
});

describe('Budapest months', () => {
  it('names the month an instant falls in, in Budapest', () => {
    expect(monthInAppTZ(new Date('2026-11-30T23:30:00Z'))).toBe('2026-12');
    expect(monthInAppTZ(new Date('2026-11-30T22:59:00Z'))).toBe('2026-11');
  });

  it('starts a month at Budapest midnight, in winter and in summer', () => {
    expect(monthStartInAppTZ('2026-12')).toBe(Date.parse('2026-11-30T23:00:00Z'));
    expect(monthStartInAppTZ('2026-07')).toBe(Date.parse('2026-06-30T22:00:00Z'));
  });

  it('steps a month across a year boundary', () => {
    expect(shiftMonthISO('2026-12', 1)).toBe('2027-01');
    expect(shiftMonthISO('2026-01', -1)).toBe('2025-12');
    expect(shiftMonthISO('2026-03', -1)).toBe('2026-02');
  });
});
