import { beforeEach, describe, expect, it, vi } from 'vitest';
import { listAuditLogs } from '@/db/queries/audit';
import { getSubscription, upsertSubscription } from '@/db/queries/subscriptions';
import { dictionaryFor } from '@/i18n/dictionary';
import type { SendPushResult } from '@/lib/push';

// The actions run for real against this file's in-memory database and audit
// log; only the session, the request language and the push service itself are
// replaced.
vi.mock('@/lib/auth', () => ({ requireUserId: async () => 'u1' }));
vi.mock('@/i18n/request', () => ({ getDict: async () => dictionaryFor('en') }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@/lib/push', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/push')>()),
  sendPush: vi.fn(),
}));

const { sendScheduledPreviewAction, sendTestNotificationAction, updateSubscriptionAction } =
  await import('./subscriptions');
const { sendPush } = await import('@/lib/push');

const subId = upsertSubscription({
  endpoint: 'https://fcm.googleapis.com/fcm/send/kitalalt',
  p256dh: 'p',
  auth: 'a',
  locale: 'hu',
});

function lastAudit() {
  const row = listAuditLogs({ page: 1, limit: 1 }).items[0];
  return { event: row.event, metadata: JSON.parse(row.metadata ?? '{}') };
}

const outcomes: [string, SendPushResult, unknown, Record<string, unknown>][] = [
  ['sent', { status: 'sent' }, { ok: true }, {}],
  [
    'gone',
    { status: 'gone', statusCode: 410 },
    { ok: false, reason: 'gone', statusCode: 410 },
    { reason: 'gone', statusCode: 410 },
  ],
  [
    'error',
    { status: 'error', statusCode: 500, message: 'boom' },
    { ok: false, reason: 'error', statusCode: 500, message: 'boom' },
    { reason: 'error', statusCode: 500, message: 'boom' },
  ],
];

describe.each([
  { name: 'test notification', action: sendTestNotificationAction, prefix: 'push.test' },
  { name: 'scheduled preview', action: sendScheduledPreviewAction, prefix: 'push.preview' },
])('$name', ({ action, prefix }) => {
  beforeEach(() => vi.mocked(sendPush).mockReset());

  it.each(outcomes)('reports a %s push and audits it', async (outcome, result, expected, meta) => {
    vi.mocked(sendPush).mockResolvedValue(result);
    const res = await action({ id: subId });
    expect(res.data).toEqual(expected);
    const audit = lastAudit();
    expect(audit.event).toBe(`${prefix}.${outcome === 'sent' ? 'success' : 'fail'}`);
    expect(audit.metadata).toMatchObject({ subscription_id: subId, ...meta });
  });

  it('reports a missing subscription without sending', async () => {
    const res = await action({ id: 'nincs' });
    expect(res.data).toEqual({ ok: false, reason: 'not-found' });
    expect(sendPush).not.toHaveBeenCalled();
    expect(lastAudit()).toMatchObject({
      event: `${prefix}.fail`,
      metadata: { subscription_id: 'nincs', reason: 'not-found' },
    });
  });
});

describe('updateSubscriptionAction', () => {
  it('stores the weekend time', async () => {
    const res = await updateSubscriptionAction({
      id: subId,
      patch: { notify_hour_weekend: 20, notify_minute_weekend: 15 },
    });
    expect(res.serverError).toBeUndefined();
    expect(res.validationErrors).toBeUndefined();
    expect(getSubscription(subId)).toMatchObject({ notify_hour_weekend: 20, notify_minute_weekend: 15 });
  });

  it('refuses a weekend hour of 24', async () => {
    const before = getSubscription(subId);
    const res = await updateSubscriptionAction({ id: subId, patch: { notify_hour_weekend: 24 } });
    expect(res.validationErrors).toBeDefined();
    expect(getSubscription(subId)?.notify_hour_weekend).toBe(before?.notify_hour_weekend);
  });
});

describe('the payloads', () => {
  it('sends the test in the device’s language and the preview as the worker would', async () => {
    vi.mocked(sendPush).mockResolvedValue({ status: 'sent' });
    await sendTestNotificationAction({ id: subId });
    await sendScheduledPreviewAction({ id: subId });
    const [test, preview] = vi.mocked(sendPush).mock.calls.map((c) => c[1]);
    expect(test).toEqual({ type: 'daily', title: 'Journal', body: dictionaryFor('hu').push.test });
    expect(preview).toMatchObject({ type: 'daily', title: 'Journal', date: expect.any(String) });
  });

  it('preview payload is marked as preview and carries no reminder token', async () => {
    vi.mocked(sendPush).mockReset();
    vi.mocked(sendPush).mockResolvedValue({ status: 'sent' });
    await sendScheduledPreviewAction({ id: subId });
    const payload = vi.mocked(sendPush).mock.calls[0][1];
    expect(payload).toMatchObject({ preview: true });
    expect(payload).not.toHaveProperty('token');
  });
});
