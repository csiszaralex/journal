// The one place a calendar day is derived. Every "today", every day-boundary
// and every date-string window in the app comes from here.
//
// Entry dates are stored as bare yyyy-MM-dd strings, so what day it is has to be
// decided somewhere. Deriving it from `new Date()` decides it in whatever zone
// the code happens to run in — the server's (UTC in the container) on a page,
// the phone's in a client component — and the home page, the streak, the stats
// and the intentions list then disagree around midnight. They are all views of
// one journal kept in one place, so they all use that place's clock.

import { addDays, format, type Locale as DateFnsLocale } from 'date-fns';
import { formatInTimeZone } from 'date-fns-tz';

/**
 * The journal's home zone. Deliberately a constant, not a setting: the stored
 * entry dates are already anchored to it, so changing it later would silently
 * re-interpret history.
 */
export const APP_TZ = 'Europe/Budapest';

const ISO_DATE = 'yyyy-MM-dd';

/** The calendar day a stored instant (Date or epoch ms) falls on, in APP_TZ. */
export function dayInAppTZ(instant: Date | number): string {
  return formatInTimeZone(instant, APP_TZ, ISO_DATE);
}

/** The hour (0–23) an instant falls on in APP_TZ — for rules that split a day
 *  somewhere other than midnight. */
export function hourInAppTZ(instant: Date | number): number {
  return Number(formatInTimeZone(instant, APP_TZ, 'H'));
}

/**
 * Whether a string names a real calendar day as yyyy-MM-dd. The pattern alone
 * would let 2026-13-45 through, which becomes an Invalid Date and makes
 * date-fns throw further down; the round trip catches it.
 */
export function isISODay(value: string | undefined): value is string {
  return (
    value !== undefined &&
    /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    !Number.isNaN(new Date(value + 'T00:00:00').getTime()) &&
    format(new Date(value + 'T00:00:00'), ISO_DATE) === value
  );
}

/** Whether a string names a real month as yyyy-MM. */
export function isISOMonth(value: string | undefined): value is string {
  return value !== undefined && /^\d{4}-\d{2}$/.test(value) && isISODay(value + '-01');
}

/**
 * The hour a journal day starts at, in APP_TZ. Before it, it still counts as
 * the previous day: at 01:30 you are writing about the evening you are still
 * in, not about the day that has barely begun. The one place this is decided.
 */
export const JOURNAL_DAY_START_HOUR = 4;

/** The journal day an instant belongs to, as yyyy-MM-dd (see JOURNAL_DAY_START_HOUR). */
export function journalDayOf(instant: Date | number): string {
  const day = dayInAppTZ(instant);
  return hourInAppTZ(instant) < JOURNAL_DAY_START_HOUR ? shiftDaysISO(day, -1) : day;
}

/** Today's journal day, as yyyy-MM-dd. Every "today" in the app is this. */
export function journalToday(): string {
  return journalDayOf(new Date());
}

/**
 * `days` calendar days after (negative: before) an ISO day.
 *
 * Pure string→string arithmetic: the input already names a day, so there is no
 * zone left to get wrong, and date-fns counts calendar days rather than 24-hour
 * blocks — a DST change inside the window does not shift the result.
 */
export function shiftDaysISO(iso: string, days: number): string {
  return format(addDays(new Date(iso + 'T00:00:00'), days), ISO_DATE);
}

/** The journal day `days` days before today — the start of a rolling window. */
export function daysAgoInAppTZ(days: number): string {
  return shiftDaysISO(journalToday(), -days);
}

/**
 * A stored instant rendered as wall-clock time in APP_TZ.
 *
 * For timestamps shown with an hour, not just a day: the server renders them
 * wherever it happens to run (UTC in the container), but the person reading
 * "signed in 21:40" is in the journal's zone and means 21:40 there.
 *
 * The zone and the language are separate questions and stay separate here: the
 * zone is fixed (see APP_TZ), the language is a setting. Pass `locale` from
 * `dates.locale` in the dictionary whenever the pattern contains month or
 * weekday names — without it date-fns spells them in English.
 */
export function formatInAppTZ(
  instant: Date | number,
  pattern: string,
  locale?: DateFnsLocale,
): string {
  return formatInTimeZone(instant, APP_TZ, pattern, { locale });
}

/**
 * A stored yyyy-MM-dd day rendered for a person to read.
 *
 * The string already names a calendar day, so it is parsed at local midnight
 * and formatted as-is — no zone conversion, which would be free to move it a
 * day either way.
 */
export function formatISODay(iso: string, pattern: string, locale?: DateFnsLocale): string {
  return format(new Date(iso + 'T00:00:00'), pattern, { locale });
}
