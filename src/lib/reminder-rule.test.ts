import { describe, expect, it } from 'vitest';
import { canSnooze, dueReminder, type ReminderTimes } from './reminder-rule';

const budapest: ReminderTimes = {
  timezone: 'Europe/Budapest',
  notify_hour: 21,
  notify_minute: 0,
  notify_hour_weekend: 20,
  notify_minute_weekend: 0,
};

describe('dueReminder', () => {
  it('weekday time on Friday, weekend time on Saturday and Sunday', () => {
    expect(dueReminder(budapest, undefined, new Date('2026-12-11T21:00:00+01:00'), false)).toBe('fixed');
    expect(dueReminder(budapest, undefined, new Date('2026-12-12T20:00:00+01:00'), false)).toBe('fixed');
    expect(dueReminder(budapest, undefined, new Date('2026-12-12T21:00:00+01:00'), false)).toBe('none');
    expect(dueReminder(budapest, undefined, new Date('2026-12-13T20:00:00+01:00'), false)).toBe('fixed');
  });

  it("weekend follows the device's clock", () => {
    const ny = { ...budapest, timezone: 'America/New_York' };
    expect(dueReminder(ny, undefined, new Date('2026-12-13T01:00:00Z'), false)).toBe('fixed');
  });

  it('fixed reminder only once a day', () => {
    const now = new Date('2026-12-11T21:00:00+01:00');
    expect(dueReminder(budapest, { snoozed_until: null }, now, false)).toBe('none');
  });

  it('due snooze is sent', () => {
    const now = new Date('2026-12-11T22:00:00+01:00');
    expect(dueReminder(budapest, { snoozed_until: now.getTime() - 1 }, now, false)).toBe('snoozed');
    expect(dueReminder(budapest, { snoozed_until: now.getTime() + 60_000 }, now, false)).toBe('none');
  });

  it('entry exists beats a due snooze and the fixed time', () => {
    const now = new Date('2026-12-11T21:00:00+01:00');
    expect(dueReminder(budapest, { snoozed_until: now.getTime() - 1 }, now, true)).toBe('none');
    expect(dueReminder(budapest, undefined, now, true)).toBe('none');
  });
});

describe('canSnooze', () => {
  const now = new Date('2026-12-11T22:00:00+01:00');

  it('snooze allowed up to the limit', () => {
    expect(canSnooze({ snooze_count: 2 }, '2026-12-11', now)).toBe(true);
    expect(canSnooze({ snooze_count: 3 }, '2026-12-11', now)).toBe(false);
    expect(canSnooze(undefined, '2026-12-11', now)).toBe(false);
  });

  it('no snooze into the next journal day', () => {
    const late = new Date('2026-12-12T03:30:00+01:00');
    expect(canSnooze({ snooze_count: 0 }, '2026-12-11', late)).toBe(false);
  });
});
