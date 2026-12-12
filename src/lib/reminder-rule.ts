import { toZonedTime } from 'date-fns-tz';
import { journalDayOf } from './date';

// When the daily reminder is due and whether it may be postponed. Pure on
// purpose: no src/db import, so its tests need no database. The worker's tick
// and the reminder route apply it to their own rows; inputs are structural.

export const SNOOZE_LIMIT = 3;
export const SNOOZE_MS = 60 * 60 * 1000;

export type ReminderTimes = {
  timezone: string;
  notify_hour: number;
  notify_minute: number;
  notify_hour_weekend: number;
  notify_minute_weekend: number;
};

export type DueReminder = 'none' | 'fixed' | 'snoozed';

/**
 * The reminder time that applies on the device's own calendar day (Saturday and
 * Sunday use the weekend time). The calendar day, not the journal day
 * (journalDayOf in src/lib/date.ts): a time after midnight such as 00:30 on
 * Saturday uses the weekend time, although it reminds about Friday's journal day.
 */
export function reminderTimeFor(sub: ReminderTimes, now: Date): { hour: number; minute: number } {
  const day = toZonedTime(now, sub.timezone).getDay();
  const weekend = day === 0 || day === 6;
  return weekend
    ? { hour: sub.notify_hour_weekend, minute: sub.notify_minute_weekend }
    : { hour: sub.notify_hour, minute: sub.notify_minute };
}

/** Whether `now` is the reminder's minute on the device's clock. */
export function atReminderTime(sub: ReminderTimes, now: Date): boolean {
  const zoned = toZonedTime(now, sub.timezone);
  const { hour, minute } = reminderTimeFor(sub, now);
  return zoned.getHours() === hour && zoned.getMinutes() === minute;
}

/**
 * What to send right now. A snooze that has come due wins over the fixed time;
 * the fixed reminder goes out only while the day has no reminder record yet.
 */
export function dueReminder(
  sub: ReminderTimes,
  record: { snoozed_until: number | null } | undefined,
  now: Date,
  dayHasEntry: boolean,
): DueReminder {
  if (dayHasEntry) return 'none';
  if (record) {
    return record.snoozed_until !== null && record.snoozed_until <= now.getTime() ? 'snoozed' : 'none';
  }
  return atReminderTime(sub, now) ? 'fixed' : 'none';
}

/** A snooze needs a record, a free slot, and must land inside the same journal day. */
export function canSnooze(record: { snooze_count: number } | undefined, date: string, now: Date): boolean {
  if (!record || record.snooze_count >= SNOOZE_LIMIT) return false;
  return journalDayOf(now.getTime() + SNOOZE_MS) === date;
}
