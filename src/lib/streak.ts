// The writing streak: a run of days with a daily entry, counted in days
// written. A run forgives a single missed day; two missed days in a row end
// it. Both the current streak (home page, stats) and the longest one (stats)
// follow this rule, so the two numbers can be compared.

import { daysBetweenISO } from './date';

/** How many days in a row may go unwritten without ending a streak. */
export const STREAK_MISSED_DAYS_ALLOWED = 1;

/** Whether two written days (yyyy-MM-dd, `earlier` first) belong to one run. */
function sameRun(earlier: string, later: string): boolean {
  return daysBetweenISO(earlier, later) <= STREAK_MISSED_DAYS_ALLOWED + 1;
}

/**
 * The streak still running on `today`: the days written in the run that ends
 * with the latest written day, or 0 once that run is over. `datesDesc` are
 * distinct written days, newest first, none after `today`. Today itself counts
 * as not yet missed, as the day is not over.
 */
export function currentStreak(datesDesc: readonly string[], today: string): number {
  if (datesDesc.length === 0) return 0;
  // The run is alive while the unwritten days since its last day, not counting
  // today, are within the allowance.
  if (daysBetweenISO(datesDesc[0], today) - 1 > STREAK_MISSED_DAYS_ALLOWED) return 0;

  let streak = 1;
  for (let i = 1; i < datesDesc.length; i++) {
    if (!sameRun(datesDesc[i], datesDesc[i - 1])) break;
    streak++;
  }
  return streak;
}

/** The most days written in any one run. `datesAsc` are distinct, oldest first. */
export function longestStreak(datesAsc: readonly string[]): number {
  if (datesAsc.length === 0) return 0;
  let longest = 1;
  let current = 1;
  for (let i = 1; i < datesAsc.length; i++) {
    current = sameRun(datesAsc[i - 1], datesAsc[i]) ? current + 1 : 1;
    if (current > longest) longest = current;
  }
  return longest;
}
