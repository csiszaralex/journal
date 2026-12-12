import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createEntry } from '@/db/queries/entries';
import {
  disableSubscription,
  getDayRecord,
  listSubscriptions,
  recordNotificationSent,
  recordSnooze,
  upsertSubscription,
} from '@/db/queries/subscriptions';
import { verifyReminderToken } from '@/lib/reminder-token';

// The tick runs for real against this file's in-memory database; only the push
// service is replaced. The real composeDailyNotification stays, so the payload
// checked here is the one a device would get.
vi.mock('@/lib/push', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/push')>()),
  sendPush: vi.fn(),
}));

const { tick } = await import('./tick');
const { sendPush } = await import('@/lib/push');

// Mondays in December 2026 and January 2027, so the weekday time applies;
// Budapest is UTC+1 then.
// Each test uses its own day, because records and entries outlive a test.
const at = (date: string, time: string) => new Date(`${date}T${time}:00+01:00`);

let n = 0;
function subscribe() {
  n += 1;
  return upsertSubscription({
    endpoint: `https://push.example.test/kitalalt-${n}`,
    p256dh: 'p',
    auth: 'a',
    timezone: 'Europe/Budapest',
    notify_hour: 21,
    notify_minute: 0,
    notify_hour_weekend: 10,
    notify_minute_weekend: 0,
  });
}

/** The token a sent reminder carries, checked against its device and day. */
function tokenFits(call: number, id: string, date: string) {
  const payload = vi.mocked(sendPush).mock.calls[call][1];
  return payload.type === 'daily' && verifyReminderToken(payload.token ?? '', id, date);
}

function sentPayloads() {
  return vi.mocked(sendPush).mock.calls.map(([sub, payload]) => ({ id: sub.id, payload }));
}

beforeEach(() => {
  vi.mocked(sendPush).mockReset();
  vi.mocked(sendPush).mockResolvedValue({ status: 'sent' });
  // Only the subscriptions a test creates take part in its ticks.
  for (const sub of listSubscriptions()) disableSubscription(sub.id);
});

describe('tick', () => {
  it('sends the fixed reminder once and records it', async () => {
    const id = subscribe();
    await tick(at('2026-12-14', '21:00'));
    await tick(at('2026-12-14', '21:00'));

    expect(sentPayloads()).toEqual([
      {
        id,
        payload: expect.objectContaining({
          type: 'daily',
          date: '2026-12-14',
          actions: { write: 'Write', snooze: 'In 1 hour' },
          snoozable: true,
        }),
      },
    ]);
    expect(getDayRecord(id, '2026-12-14')).toBeDefined();
    expect(tokenFits(0, id, '2026-12-14')).toBe(true);
  });

  it('sends a due snooze to that device only and clears it', async () => {
    const snoozed = subscribe();
    const other = subscribe();
    recordNotificationSent(snoozed, '2026-12-21');
    recordNotificationSent(other, '2026-12-21');
    recordSnooze(snoozed, '2026-12-21', at('2026-12-21', '22:00').getTime());

    await tick(at('2026-12-21', '22:01'));

    expect(sentPayloads()).toEqual([{ id: snoozed, payload: expect.objectContaining({ snoozable: true }) }]);
    expect(tokenFits(0, snoozed, '2026-12-21')).toBe(true);
    expect(tokenFits(0, other, '2026-12-21')).toBe(false);
    expect(getDayRecord(snoozed, '2026-12-21')?.snoozed_until).toBeNull();
  });

  it('clears the snooze even when the send fails', async () => {
    vi.mocked(sendPush).mockResolvedValue({ status: 'error', message: 'x' });
    const id = subscribe();
    recordNotificationSent(id, '2026-12-28');
    recordSnooze(id, '2026-12-28', at('2026-12-28', '22:00').getTime());

    await tick(at('2026-12-28', '22:00'));

    expect(sendPush).toHaveBeenCalledOnce();
    expect(getDayRecord(id, '2026-12-28')?.snoozed_until).toBeNull();
  });

  it('last allowed reminder cannot be snoozed again', async () => {
    const id = subscribe();
    recordNotificationSent(id, '2027-01-04');
    const until = at('2027-01-04', '22:00').getTime();
    for (let i = 0; i < 3; i++) recordSnooze(id, '2027-01-04', until);
    expect(getDayRecord(id, '2027-01-04')?.snooze_count).toBe(3);

    await tick(at('2027-01-04', '22:00'));

    expect(sentPayloads()).toEqual([{ id, payload: expect.objectContaining({ snoozable: false }) }]);
  });

  it('no reminder once the day has an entry', async () => {
    const id = subscribe();
    createEntry({ entry_date: '2027-01-11', text: 'Kitalalt bejegyzes.' });

    await tick(at('2027-01-11', '21:00'));

    expect(sendPush).not.toHaveBeenCalled();
    expect(getDayRecord(id, '2027-01-11')).toBeUndefined();
  });
});
