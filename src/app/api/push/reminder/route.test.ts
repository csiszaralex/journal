import { NextRequest } from 'next/server';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  getDayRecord,
  recordNotificationSent,
  recordSnooze,
  upsertSubscription,
} from '@/db/queries/subscriptions';
import { dictionaryFor } from '@/i18n/dictionary';
import { SNOOZE_MS } from '@/lib/reminder-rule';

// The route runs for real against this file's in-memory database; only what
// needs a Next request scope or a push service is replaced.
vi.mock('@/lib/auth', () => ({ auth: vi.fn(async () => ({ user: { id: 'u1' } })) }));
vi.mock('@/i18n/request', () => ({ getDict: async () => dictionaryFor('en') }));
vi.mock('@/lib/push', () => ({ dismissNotificationsForDate: vi.fn(async () => {}) }));

const { POST } = await import('./route');
const { auth } = await import('@/lib/auth');
const { dismissNotificationsForDate } = await import('@/lib/push');

// Noon in Budapest: the journal day is the calendar day, and an hour's snooze
// still lands inside it.
const NOW = new Date('2026-05-04T10:00:00Z');
const TODAY = '2026-05-04';

function reminder(body: unknown) {
  return POST(
    new NextRequest('http://localhost:3000/api/push/reminder', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'sec-fetch-site': 'same-origin' },
      body: JSON.stringify(body),
    }),
  );
}

let counter = 0;

/** A device, with today's reminder already sent unless told otherwise. */
function device({ sent = true } = {}) {
  counter += 1;
  const endpoint = `https://fcm.googleapis.com/fcm/send/kitalalt-${counter}`;
  const id = upsertSubscription({ endpoint, p256dh: 'kitalalt-p256dh', auth: 'kitalalt-auth' });
  if (sent) recordNotificationSent(id, TODAY);
  return { id, endpoint };
}

beforeAll(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
});

afterAll(() => {
  vi.useRealTimers();
});

beforeEach(() => {
  vi.mocked(dismissNotificationsForDate).mockClear();
});

describe('POST /api/push/reminder', () => {
  it('refuses without a session', async () => {
    vi.mocked(auth).mockResolvedValueOnce(null as never);
    const { endpoint } = device();
    const res = await reminder({ action: 'opened', date: TODAY, endpoint });
    expect(res.status).toBe(401);
    expect(dismissNotificationsForDate).not.toHaveBeenCalled();
  });

  it('refuses a bad date', async () => {
    const { endpoint } = device();
    const res = await reminder({ action: 'opened', date: 'tegnap', endpoint });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'Invalid request body' });
    expect(dismissNotificationsForDate).not.toHaveBeenCalled();
  });

  it('snooze records and closes the reminder everywhere', async () => {
    const { id, endpoint } = device();
    const res = await reminder({ action: 'snoozed', date: TODAY, endpoint });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(getDayRecord(id, TODAY)).toMatchObject({
      snooze_count: 1,
      snoozed_until: NOW.getTime() + SNOOZE_MS,
    });
    expect(dismissNotificationsForDate).toHaveBeenCalledWith(TODAY);
  });

  it('snooze past the limit is refused', async () => {
    const { id, endpoint } = device();
    for (let i = 0; i < 3; i += 1) recordSnooze(id, TODAY, NOW.getTime());
    const res = await reminder({ action: 'snoozed', date: TODAY, endpoint });
    expect(await res.json()).toEqual({ ok: false, reason: 'limit' });
    expect(getDayRecord(id, TODAY)?.snooze_count).toBe(3);
    expect(dismissNotificationsForDate).not.toHaveBeenCalled();
  });

  it('snooze from an unknown device changes nothing', async () => {
    const res = await reminder({
      action: 'snoozed',
      date: TODAY,
      endpoint: 'https://fcm.googleapis.com/fcm/send/kitalalt-ismeretlen',
    });
    expect(await res.json()).toEqual({ ok: false, reason: 'unknown-device' });
    expect(dismissNotificationsForDate).not.toHaveBeenCalled();
  });

  it('snooze without a sent reminder that day changes nothing', async () => {
    const { id, endpoint } = device({ sent: false });
    const res = await reminder({ action: 'snoozed', date: TODAY, endpoint });
    expect(await res.json()).toEqual({ ok: false, reason: 'limit' });
    expect(getDayRecord(id, TODAY)).toBeUndefined();
    expect(dismissNotificationsForDate).not.toHaveBeenCalled();
  });

  it('open records once and closes the reminder everywhere', async () => {
    const { id, endpoint } = device();
    const first = await reminder({ action: 'opened', date: TODAY, endpoint });
    expect(await first.json()).toEqual({ ok: true });
    expect(getDayRecord(id, TODAY)?.opened_at).toBe(NOW.getTime());
    expect(dismissNotificationsForDate).toHaveBeenCalledWith(TODAY);

    vi.setSystemTime(NOW.getTime() + 60_000);
    try {
      await reminder({ action: 'opened', date: TODAY, endpoint });
    } finally {
      vi.setSystemTime(NOW);
    }
    expect(getDayRecord(id, TODAY)?.opened_at).toBe(NOW.getTime());
  });

  it('open from an unknown device still closes the reminder everywhere', async () => {
    const res = await reminder({
      action: 'opened',
      date: TODAY,
      endpoint: 'https://fcm.googleapis.com/fcm/send/kitalalt-ismeretlen',
    });
    expect(await res.json()).toEqual({ ok: true });
    expect(dismissNotificationsForDate).toHaveBeenCalledWith(TODAY);
  });

  it('dismiss records and closes nothing', async () => {
    const { id, endpoint } = device();
    const res = await reminder({ action: 'dismissed', date: TODAY, endpoint });
    expect(await res.json()).toEqual({ ok: true });
    expect(getDayRecord(id, TODAY)?.dismissed_at).toBe(NOW.getTime());
    expect(dismissNotificationsForDate).not.toHaveBeenCalled();
  });
});
