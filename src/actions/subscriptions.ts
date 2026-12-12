'use server';

import { logAudit } from '@/db/queries/audit';
import {
  getSubscription,
  removeSubscription,
  updateSubscription,
} from '@/db/queries/subscriptions';
import { dictionaryFor } from '@/i18n/dictionary';
import { APP_NAME } from '@/lib/brand';
import { composeDailyNotification, localeForSubscription, sendPush } from '@/lib/push';
import type { PushPayload } from '@/lib/push-payload';
import { authActionClient } from '@/lib/safe-action';
import { DEVICE_LABEL_MAX_LENGTH, timeZoneSchema } from '@/lib/validation';
import { journalToday } from '@/lib/date';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';

const idSchema = z.object({ id: z.string().min(1) });

const patchSchema = z.object({
  id: z.string().min(1),
  patch: z.object({
    device_label: z.string().max(DEVICE_LABEL_MAX_LENGTH).optional(),
    timezone: timeZoneSchema.optional(),
    notify_hour: z.number().int().min(0).max(23).optional(),
    notify_minute: z.number().int().min(0).max(59).optional(),
    notify_hour_weekend: z.number().int().min(0).max(23).optional(),
    notify_minute_weekend: z.number().int().min(0).max(59).optional(),
    enabled: z.number().int().min(0).max(1).optional(),
  }),
});

export type SendActionResult =
  | { ok: true }
  | { ok: false; reason: 'not-found' | 'gone' | 'error'; message?: string; statusCode?: number };

export const updateSubscriptionAction = authActionClient
  .inputSchema(patchSchema)
  .action(async ({ parsedInput }) => {
    updateSubscription(parsedInput.id, parsedInput.patch);
    logAudit('push.update', { subscription_id: parsedInput.id });
    revalidatePath('/settings/devices');
  });

export const deleteSubscriptionAction = authActionClient
  .inputSchema(idSchema)
  .action(async ({ parsedInput }) => {
    const sub = getSubscription(parsedInput.id);
    if (sub) removeSubscription(sub.endpoint);
    logAudit('push.delete', { subscription_id: parsedInput.id });
    revalidatePath('/settings/devices');
  });

/**
 * Sends one push and turns the outcome into both the action's answer and its
 * audit line (`<event>.success` or `<event>.fail`), so the two buttons on the
 * devices page report alike.
 */
async function sendAndAudit(
  event: 'push.test' | 'push.preview',
  sub: NonNullable<ReturnType<typeof getSubscription>>,
  payload: PushPayload,
  successDetail: Record<string, unknown> = {},
): Promise<SendActionResult> {
  const subscription_id = sub.id;
  const result = await sendPush(sub, payload);
  if (result.status === 'sent') {
    logAudit(`${event}.success`, { subscription_id, ...successDetail });
    return { ok: true };
  }
  if (result.status === 'gone') {
    logAudit(`${event}.fail`, { subscription_id, reason: 'gone', statusCode: result.statusCode });
    return { ok: false, reason: 'gone', statusCode: result.statusCode };
  }
  const { statusCode, message } = result;
  logAudit(`${event}.fail`, { subscription_id, reason: 'error', statusCode, message });
  return { ok: false, reason: 'error', statusCode, message };
}

export const sendTestNotificationAction = authActionClient
  .inputSchema(idSchema)
  .action(async ({ parsedInput }): Promise<SendActionResult> => {
    const sub = getSubscription(parsedInput.id);
    if (!sub) {
      logAudit('push.test.fail', { subscription_id: parsedInput.id, reason: 'not-found' });
      return { ok: false, reason: 'not-found' };
    }
    // Addressed to one device, so it speaks that device's language rather than
    // the one this browser happens to be using — the point of the button is to
    // show what will actually arrive there.
    return sendAndAudit('push.test', sub, {
      type: 'daily',
      title: APP_NAME,
      body: dictionaryFor(localeForSubscription(sub.locale)).push.test,
    });
  });

export const sendScheduledPreviewAction = authActionClient
  .inputSchema(idSchema)
  .action(async ({ parsedInput }): Promise<SendActionResult> => {
    const sub = getSubscription(parsedInput.id);
    if (!sub) {
      logAudit('push.preview.fail', { subscription_id: parsedInput.id, reason: 'not-found' });
      return { ok: false, reason: 'not-found' };
    }
    // The journal day, as the worker uses it (see tick in src/worker/tick.ts).
    const todayStr = journalToday();
    // The same composition the worker sends, so the preview is the message the
    // schedule would have sent rather than an approximation of it. Only the
    // preview carries `preview: true`; the worker never sets it.
    return sendAndAudit(
      'push.preview',
      sub,
      { ...composeDailyNotification(sub, todayStr, { snoozable: true }), preview: true },
      { date: todayStr },
    );
  });

export const toggleSubscriptionAction = authActionClient
  .inputSchema(z.object({ id: z.string().min(1), enabled: z.boolean() }))
  .action(async ({ parsedInput }) => {
    updateSubscription(parsedInput.id, { enabled: parsedInput.enabled ? 1 : 0 });
    logAudit('push.toggle', { subscription_id: parsedInput.id, enabled: parsedInput.enabled });
    revalidatePath('/settings/devices');
  });

