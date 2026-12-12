import { describe, expect, it } from 'vitest';
import { DEFAULT_NOTIFY_HOUR, DEFAULT_NOTIFY_MINUTE } from '@/lib/reminder-defaults';
import {
  clearSnooze,
  getDayRecord,
  getSubscription,
  getSubscriptionByEndpoint,
  recordDismissed,
  recordNotificationSent,
  recordOpened,
  recordSnooze,
  removeSubscription,
  upsertSubscription,
} from './subscriptions';

let counter = 0;

function subscribe() {
  counter += 1;
  const endpoint = `https://fcm.googleapis.com/fcm/send/kitalalt-${counter}`;
  const id = upsertSubscription({ endpoint, p256dh: 'kitalalt-p256dh', auth: 'kitalalt-auth' });
  return { id, endpoint };
}

describe('subscriptions', () => {
  it('new subscription gets the default time for weekdays and weekend', () => {
    const { id } = subscribe();
    const row = getSubscription(id);
    expect(row?.notify_hour).toBe(DEFAULT_NOTIFY_HOUR);
    expect(row?.notify_minute).toBe(DEFAULT_NOTIFY_MINUTE);
    expect(row?.notify_hour_weekend).toBe(DEFAULT_NOTIFY_HOUR);
    expect(row?.notify_minute_weekend).toBe(DEFAULT_NOTIFY_MINUTE);
  });

  it("event updates need the day's row", () => {
    const { id } = subscribe();
    const date = '2026-12-11';
    expect(recordSnooze(id, date, 5000)).toBe(false);
    expect(recordOpened(id, date, 5000)).toBe(false);
    expect(recordDismissed(id, date, 5000)).toBe(false);
    expect(getDayRecord(id, date)).toBeUndefined();
  });

  it('snooze counts up and clears', () => {
    const { id } = subscribe();
    const date = '2026-12-11';
    recordNotificationSent(id, date);
    expect(recordSnooze(id, date, 1000)).toBe(true);
    expect(recordSnooze(id, date, 2000)).toBe(true);
    let day = getDayRecord(id, date);
    expect(day?.snooze_count).toBe(2);
    expect(day?.snoozed_until).toBe(2000);

    clearSnooze(id, date);
    day = getDayRecord(id, date);
    expect(day?.snoozed_until).toBeNull();
    expect(day?.snooze_count).toBe(2);
  });

  it('first open wins', () => {
    const { id } = subscribe();
    const date = '2026-12-11';
    recordNotificationSent(id, date);
    expect(recordOpened(id, date, 1000)).toBe(true);
    recordOpened(id, date, 2000);
    expect(getDayRecord(id, date)?.opened_at).toBe(1000);
  });

  it('first dismissal wins', () => {
    const { id } = subscribe();
    const date = '2026-12-11';
    recordNotificationSent(id, date);
    expect(recordDismissed(id, date, 1000)).toBe(true);
    recordDismissed(id, date, 2000);
    expect(getDayRecord(id, date)?.dismissed_at).toBe(1000);
  });

  it('finds a subscription by endpoint', () => {
    const { id, endpoint } = subscribe();
    expect(getSubscriptionByEndpoint(endpoint)?.id).toBe(id);
    expect(getSubscriptionByEndpoint('https://fcm.googleapis.com/fcm/send/kitalalt-nincs')).toBeUndefined();
  });

  it('removes a device together with its reminder records', () => {
    const { id, endpoint } = subscribe();
    recordNotificationSent(id, '2026-12-11');
    recordNotificationSent(id, '2026-12-12');

    removeSubscription(endpoint);

    expect(getSubscription(id)).toBeUndefined();
    expect(getDayRecord(id, '2026-12-11')).toBeUndefined();
    expect(getDayRecord(id, '2026-12-12')).toBeUndefined();
  });
});
