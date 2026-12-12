// The proof a service worker carries when it reports what happened to a daily
// reminder (POST /api/push/reminder).
//
// A session cannot be that proof: the service worker acts on a notification
// hours after it arrived, when the session cookie has often expired, and its
// own request was refused by the same-origin write guard in production. So the
// worker signs each reminder for the one device and the one journal day it was
// sent to, and the route accepts an event only with that signature. A token leaks
// nothing and is worth one device's one day.

import { createHmac, timingSafeEqual } from 'node:crypto';
import { env } from '@/env';

/** Separates these signatures from anything else ever keyed with AUTH_SECRET. */
const DOMAIN = 'daily-reminder';

function sign(subscriptionId: string, date: string): Buffer {
  const secret = env.AUTH_SECRET;
  // An empty key would sign with a value anyone can reproduce.
  if (!secret) throw new Error('AUTH_SECRET is not set');
  return createHmac('sha256', secret).update(`${DOMAIN}\n${subscriptionId}\n${date}`).digest();
}

/** The token the daily reminder for one device on one journal day carries. */
export function reminderToken(subscriptionId: string, date: string): string {
  return sign(subscriptionId, date).toString('base64url');
}

/** Whether `token` was issued by reminderToken for this device and day. */
export function verifyReminderToken(token: string, subscriptionId: string, date: string): boolean {
  // Compared as text, not decoded: Node's base64url decoder skips characters
  // outside the alphabet, so a decoded comparison would accept altered tokens.
  const expected = Buffer.from(reminderToken(subscriptionId, date));
  const given = Buffer.from(token);
  // timingSafeEqual throws on a length mismatch, and the length is no secret.
  if (given.length !== expected.length) return false;
  return timingSafeEqual(given, expected);
}
