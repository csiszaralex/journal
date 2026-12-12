export const dynamic = 'force-dynamic';

import { getDict } from '@/i18n/request';
import { withSession } from '@/lib/api-route';
import { ISO_DAY_PATTERN } from '@/lib/date';
import { limitPush } from '@/lib/rate-limit';
import { dismissNotificationsForDate } from '@/lib/push';
import { canSnooze, SNOOZE_MS } from '@/lib/reminder-rule';
import {
  getDayRecord,
  getSubscriptionByEndpoint,
  recordDismissed,
  recordOpened,
  recordSnooze,
} from '@/db/queries/subscriptions';
import { NextResponse } from 'next/server';
import { z } from 'zod';

// What a device did with the day's reminder. The service worker reports it
// with its own push endpoint, which is how the event finds the device's row.
const schema = z.object({
  action: z.enum(['opened', 'snoozed', 'dismissed']),
  date: z.string().regex(ISO_DAY_PATTERN),
  endpoint: z.url(),
});

export const POST = withSession(async (req) => {
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    const d = await getDict();
    return NextResponse.json({ error: d.errors.api.invalidRequestBody }, { status: 400 });
  }
  const { action, date, endpoint } = parsed.data;
  const sub = getSubscriptionByEndpoint(endpoint);

  switch (action) {
    case 'opened':
      // The open happened even if this device is unknown here, so the day's
      // reminder still closes everywhere.
      if (sub) recordOpened(sub.id, date, Date.now());
      await dismissNotificationsForDate(date);
      return NextResponse.json({ ok: true });

    case 'snoozed': {
      if (!sub) return NextResponse.json({ ok: false, reason: 'unknown-device' });
      // A day without a sent reminder has no record, and canSnooze refuses it
      // the same way as a used-up limit.
      if (!canSnooze(getDayRecord(sub.id, date), date, new Date())) {
        return NextResponse.json({ ok: false, reason: 'limit' });
      }
      recordSnooze(sub.id, date, Date.now() + SNOOZE_MS);
      await dismissNotificationsForDate(date);
      return NextResponse.json({ ok: true });
    }

    case 'dismissed':
      // Swiping one device's notification away says nothing about the others.
      if (sub) recordDismissed(sub.id, date, Date.now());
      return NextResponse.json({ ok: true });
  }
}, { limit: limitPush });
