import { NextRequest } from 'next/server';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  getDayRecord,
  recordNotificationSent,
  recordSnooze,
  upsertSubscription,
} from '@/db/queries/subscriptions';
import { dictionaryFor } from '@/i18n/dictionary';
import { SNOOZE_MS } from '@/lib/reminder-rule';
import { reminderToken } from '@/lib/reminder-token';

// The route runs for real against this file's in-memory database; only what
// needs a Next request scope or a push service is replaced. The reminder token
// is the only proof the route takes; auth is stubbed only because next-auth
// cannot load under Vitest, and the tests check it is never asked.
vi.mock('@/lib/auth', () => ({ auth: vi.fn() }));
vi.mock('@/i18n/request', () => ({ getDict: async () => dictionaryFor('en') }));
vi.mock('@/lib/push', () => ({ dismissNotificationsForDate: vi.fn(async () => {}) }));

const { POST } = await import('./route');
const { dismissNotificationsForDate } = await import('@/lib/push');
const { auth } = await import('@/lib/auth');

// Noon in Budapest: the journal day is the calendar day, and an hour's snooze
// still lands inside it.
const NOW = new Date('2026-05-04T10:00:00Z');
const TODAY = '2026-05-04';

// Sent without Sec-Fetch-Site or a cookie, as nothing but the token is checked.
function post(body: unknown) {
  return POST(
    new NextRequest('http://localhost:3000/api/push/reminder', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }),
  );
}

type Device = { id: string; endpoint: string };
type Action = 'opened' | 'snoozed' | 'dismissed';

/** An event from `dev` carrying the token its reminder for `date` came with. */
function reminder(action: Action, dev: Device, date = TODAY) {
  return post({ action, date, endpoint: dev.endpoint, token: reminderToken(dev.id, date) });
}

const UNKNOWN: Device = {
  id: 'kitalalt-ismeretlen',
  endpoint: 'https://fcm.googleapis.com/fcm/send/kitalalt-ismeretlen',
};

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

afterEach(() => {
  expect(auth).not.toHaveBeenCalled();
});

describe('POST /api/push/reminder', () => {
  it('refuses a bad date', async () => {
    const dev = device();
    const res = await post({ action: 'opened', date: 'tegnap', endpoint: dev.endpoint, token: 'x' });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'Invalid request body' });
    expect(dismissNotificationsForDate).not.toHaveBeenCalled();
  });

  describe.each<Action>(['opened', 'snoozed', 'dismissed'])('%s with a token that does not fit', (action) => {
    const cases: Record<string, (dev: Device) => string | undefined> = {
      missing: () => undefined,
      forged: () => 'kitalalt-hamis-token',
      'another day': (dev) => reminderToken(dev.id, '2026-05-03'),
      'another device': () => reminderToken('kitalalt-masik', TODAY),
    };
    it.each(Object.entries(cases))('%s: 403, nothing written or closed', async (_name, tokenFor) => {
      const dev = device();
      const before = getDayRecord(dev.id, TODAY);
      const res = await post({ action, date: TODAY, endpoint: dev.endpoint, token: tokenFor(dev) });
      expect(res.status).toBe(403);
      expect(await res.json()).toEqual({ ok: false, reason: 'bad-token' });
      expect(getDayRecord(dev.id, TODAY)).toEqual(before);
      expect(dismissNotificationsForDate).not.toHaveBeenCalled();
    });
  });

  it('throttles one device without touching another', async () => {
    const busy = device();
    for (let i = 0; i < 60; i += 1) {
      expect((await reminder('dismissed', busy)).status).toBe(200);
    }
    const refused = await reminder('dismissed', busy);
    expect(refused.status).toBe(429);
    expect(refused.headers.get('Retry-After')).toBe('60');

    expect((await reminder('dismissed', device())).status).toBe(200);
  });

  it('snooze records and closes the reminder on the other devices', async () => {
    const dev = device();
    const res = await reminder('snoozed', dev);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(getDayRecord(dev.id, TODAY)).toMatchObject({
      snooze_count: 1,
      snoozed_until: NOW.getTime() + SNOOZE_MS,
    });
    expect(dismissNotificationsForDate).toHaveBeenCalledWith(TODAY, { exceptEndpoint: dev.endpoint });
  });

  it('snooze past the limit is refused', async () => {
    const dev = device();
    for (let i = 0; i < 3; i += 1) recordSnooze(dev.id, TODAY, NOW.getTime());
    const res = await reminder('snoozed', dev);
    expect(await res.json()).toEqual({ ok: false, reason: 'limit' });
    expect(getDayRecord(dev.id, TODAY)?.snooze_count).toBe(3);
    expect(dismissNotificationsForDate).not.toHaveBeenCalled();
  });

  it('snooze from an unknown device changes nothing', async () => {
    const res = await reminder('snoozed', UNKNOWN);
    expect(await res.json()).toEqual({ ok: false, reason: 'unknown-device' });
    expect(dismissNotificationsForDate).not.toHaveBeenCalled();
  });

  it('snooze without a sent reminder that day changes nothing', async () => {
    const dev = device({ sent: false });
    const res = await reminder('snoozed', dev);
    expect(await res.json()).toEqual({ ok: false, reason: 'limit' });
    expect(getDayRecord(dev.id, TODAY)).toBeUndefined();
    expect(dismissNotificationsForDate).not.toHaveBeenCalled();
  });

  it('open records once and closes the reminder everywhere', async () => {
    const dev = device();
    const first = await reminder('opened', dev);
    expect(await first.json()).toEqual({ ok: true });
    expect(getDayRecord(dev.id, TODAY)?.opened_at).toBe(NOW.getTime());
    expect(dismissNotificationsForDate).toHaveBeenCalledWith(TODAY);

    vi.setSystemTime(NOW.getTime() + 60_000);
    try {
      await reminder('opened', dev);
    } finally {
      vi.setSystemTime(NOW);
    }
    expect(getDayRecord(dev.id, TODAY)?.opened_at).toBe(NOW.getTime());
  });

  it('open from an unknown device closes nothing', async () => {
    const res = await reminder('opened', UNKNOWN);
    expect(await res.json()).toEqual({ ok: true });
    expect(dismissNotificationsForDate).not.toHaveBeenCalled();
  });

  it('dismiss records and closes nothing', async () => {
    const dev = device();
    const res = await reminder('dismissed', dev);
    expect(await res.json()).toEqual({ ok: true });
    expect(getDayRecord(dev.id, TODAY)?.dismissed_at).toBe(NOW.getTime());
    expect(dismissNotificationsForDate).not.toHaveBeenCalled();
  });
});
