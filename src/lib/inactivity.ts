// The inactivity rule, apart from the timer that enforces it (InactivityTimer):
// which phase a session is in, where the last activity is kept, and where the
// sign-in page may send the user back to.

import { INACTIVITY_TIMEOUT_MS, INACTIVITY_WARNING_BEFORE_MS } from './inactivity-config';

/**
 * LocalStorage key of the last activity's time (ms since the epoch), shared by
 * every tab of the app: activity in one keeps the others signed in, and a page
 * opened or brought back from the background reads how long the device has
 * really been idle. The sign-in page removes it, so a sign-in starts afresh.
 */
export const LAST_ACTIVITY_KEY = 'journal_last_activity';

export type InactivityPhase =
  | { kind: 'active' }
  | { kind: 'warning'; secondsLeft: number }
  | { kind: 'expired' };

/** Where a session stands `now`, given its last activity. */
export function inactivityPhase(lastActivity: number, now: number): InactivityPhase {
  const left = lastActivity + INACTIVITY_TIMEOUT_MS - now;
  if (left <= 0) return { kind: 'expired' };
  if (left <= INACTIVITY_WARNING_BEFORE_MS) return { kind: 'warning', secondsLeft: Math.ceil(left / 1000) };
  return { kind: 'active' };
}

/**
 * `value` if it is a path on this site, else null. The sign-in page sends the
 * user back to it, so anything that could leave the site (`//host`, `/\host`,
 * a full URL) is refused.
 */
export function safeReturnPath(value: string | null | undefined): string | null {
  if (!value || !value.startsWith('/')) return null;
  if (value.startsWith('//') || value.startsWith('/\\')) return null;
  return value;
}
