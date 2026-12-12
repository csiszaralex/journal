export const dynamic = 'force-dynamic';

import { getDict } from '@/i18n/request';
import { tooManyRequests } from '@/lib/api-route';
import { ISO_DAY_PATTERN } from '@/lib/date';
import { clientIp, limitPush, limitReminderSource } from '@/lib/rate-limit';
import { dismissNotificationsForDate } from '@/lib/push';
import { canSnooze, SNOOZE_MS } from '@/lib/reminder-rule';
import { verifyReminderToken } from '@/lib/reminder-token';
import {
  getDayRecord,
  getSubscriptionByEndpoint,
  recordDismissed,
  recordOpened,
  recordSnooze,
} from '@/db/queries/subscriptions';
import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';

// What a device did with the day's reminder. The service worker reports it
// with its own push endpoint, which is how the event finds the device's row,
// and with the token the reminder arrived with (src/lib/reminder-token.ts).
//
// Deliberately not behind withSession or refusedWrite: the service worker acts
// on a notification long after the session that subscribed it may have expired,
// and in production its request was refused by the same-origin write guard
// (2026-12-10: one 403 from that guard, one 401 from an expired session). The
// token replaces both: it is signed by the server, is good for one device on
// one day only, and a page on another site cannot have it.
const schema = z.object({
  action: z.enum(['opened', 'snoozed', 'dismissed']),
  date: z.string().regex(ISO_DAY_PATTERN),
  endpoint: z.url(),
  // Optional so that an event without one is refused as a bad token (403), the
  // same as a forged one, rather than as a malformed body.
  token: z.string().optional(),
});

function badToken() {
  return NextResponse.json({ ok: false, reason: 'bad-token' }, { status: 403 });
}

export async function POST(req: NextRequest): Promise<Response> {
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    const d = await getDict();
    return NextResponse.json({ error: d.errors.api.invalidRequestBody }, { status: 400 });
  }
  const { action, date, endpoint, token } = parsed.data;

  // Before anything is looked up: requests that never prove a token are
  // otherwise unthrottled, as no session gates this route.
  const byIp = limitReminderSource(clientIp(req));
  if (!byIp.ok) return tooManyRequests(byIp);

  const sub = getSubscriptionByEndpoint(endpoint);

  // Without a row there is no id to check the token against, and so nothing
  // this request may change: an unknown device's events are only answered.
  if (!sub) {
    if (action === 'snoozed') return NextResponse.json({ ok: false, reason: 'unknown-device' });
    return NextResponse.json({ ok: true });
  }
  if (!verifyReminderToken(token ?? '', sub.id, date)) return badToken();

  // Keyed by the device rather than a user: there is no session to name one.
  const limited = limitPush(`reminder:${sub.id}`);
  if (!limited.ok) return tooManyRequests(limited);

  switch (action) {
    case 'opened':
      recordOpened(sub.id, date, Date.now());
      await dismissNotificationsForDate(date);
      return NextResponse.json({ ok: true });

    case 'snoozed': {
      // A day without a sent reminder has no record, and canSnooze refuses it
      // the same way as a used-up limit.
      if (!canSnooze(getDayRecord(sub.id, date), date, new Date())) {
        return NextResponse.json({ ok: false, reason: 'limit' });
      }
      recordSnooze(sub.id, date, Date.now() + SNOOZE_MS);
      // The snoozing device closed its own notification already.
      await dismissNotificationsForDate(date, { exceptEndpoint: endpoint });
      return NextResponse.json({ ok: true });
    }

    case 'dismissed':
      // Swiping one device's notification away says nothing about the others.
      recordDismissed(sub.id, date, Date.now());
      return NextResponse.json({ ok: true });
  }
}
