import { and, eq, isNull, sql } from "drizzle-orm";
import { createId } from "@paralleldrive/cuid2";
import { db } from "../client";
import { pushSubscriptions, notificationsSent } from "../schema";
import { DEFAULT_NOTIFY_HOUR, DEFAULT_NOTIFY_MINUTE } from "@/lib/reminder-defaults";

export type CreateSubscriptionInput = {
  endpoint: string;
  p256dh: string;
  auth: string;
  device_label?: string;
  user_agent?: string;
  locale?: string;
  timezone?: string;
  notify_hour?: number;
  notify_minute?: number;
  notify_hour_weekend?: number;
  notify_minute_weekend?: number;
};

export function upsertSubscription(input: CreateSubscriptionInput) {
  const now = Date.now();

  const existing = getSubscriptionByEndpoint(input.endpoint);

  if (existing) {
    // Re-subscribing refreshes the language too: the same device coming back
    // after its browser or its owner changed language should be notified in the
    // one it asks for now, not the one it asked for the first time.
    db.update(pushSubscriptions)
      .set({
        p256dh: input.p256dh,
        auth: input.auth,
        locale: input.locale ?? existing.locale,
        last_seen_at: now,
      })
      .where(eq(pushSubscriptions.id, existing.id))
      .run();
    return existing.id;
  }

  const id = createId();
  db.insert(pushSubscriptions)
    .values({
      id,
      endpoint: input.endpoint,
      p256dh: input.p256dh,
      auth: input.auth,
      device_label: input.device_label ?? "Unknown device",
      user_agent: input.user_agent ?? null,
      locale: input.locale ?? null,
      timezone: input.timezone ?? "Europe/Budapest",
      notify_hour: input.notify_hour ?? DEFAULT_NOTIFY_HOUR,
      notify_minute: input.notify_minute ?? DEFAULT_NOTIFY_MINUTE,
      notify_hour_weekend: input.notify_hour_weekend ?? DEFAULT_NOTIFY_HOUR,
      notify_minute_weekend: input.notify_minute_weekend ?? DEFAULT_NOTIFY_MINUTE,
      created_at: now,
      last_seen_at: now,
    })
    .run();

  return id;
}

/**
 * Removes a device and its reminder records. notifications_sent references the
 * device without a cascade, so its rows go first, in the same transaction:
 * otherwise a device that was ever sent a reminder cannot be removed.
 */
export function removeSubscription(endpoint: string) {
  db.transaction((tx) => {
    const sub = tx
      .select({ id: pushSubscriptions.id })
      .from(pushSubscriptions)
      .where(eq(pushSubscriptions.endpoint, endpoint))
      .get();
    if (!sub) return;
    tx.delete(notificationsSent).where(eq(notificationsSent.subscription_id, sub.id)).run();
    tx.delete(pushSubscriptions).where(eq(pushSubscriptions.id, sub.id)).run();
  });
}

export function listSubscriptions() {
  return db.select().from(pushSubscriptions).all();
}

export function getSubscription(id: string) {
  return db
    .select()
    .from(pushSubscriptions)
    .where(eq(pushSubscriptions.id, id))
    .get();
}

export function getSubscriptionByEndpoint(endpoint: string) {
  return db
    .select()
    .from(pushSubscriptions)
    .where(eq(pushSubscriptions.endpoint, endpoint))
    .get();
}

export function updateSubscription(
  id: string,
  patch: Partial<{
    device_label: string;
    timezone: string;
    notify_hour: number;
    notify_minute: number;
    notify_hour_weekend: number;
    notify_minute_weekend: number;
    enabled: number;
  }>
) {
  db.update(pushSubscriptions).set(patch).where(eq(pushSubscriptions.id, id)).run();
}

export function disableSubscription(id: string) {
  db.update(pushSubscriptions)
    .set({ enabled: 0 })
    .where(eq(pushSubscriptions.id, id))
    .run();
}

export function recordNotificationSent(subscriptionId: string, date: string) {
  db.insert(notificationsSent)
    .values({
      subscription_id: subscriptionId,
      date,
      sent_at: Date.now(),
    })
    .onConflictDoNothing()
    .run();
}

export type DayRecord = typeof notificationsSent.$inferSelect;

function dayRow(subscriptionId: string, date: string) {
  return and(
    eq(notificationsSent.subscription_id, subscriptionId),
    eq(notificationsSent.date, date)
  );
}

export function getDayRecord(subscriptionId: string, date: string): DayRecord | undefined {
  return db.select().from(notificationsSent).where(dayRow(subscriptionId, date)).get();
}

// The event updates below only touch the day's existing row: a snooze, an open
// or a dismissal always follows a sent reminder, so a missing row means the
// event belongs to no reminder and is dropped. Each returns whether a row was
// updated.

export function recordSnooze(subscriptionId: string, date: string, until: number) {
  const result = db
    .update(notificationsSent)
    .set({
      snooze_count: sql`${notificationsSent.snooze_count} + 1`,
      snoozed_until: until,
    })
    .where(dayRow(subscriptionId, date))
    .run();
  return result.changes > 0;
}

export function clearSnooze(subscriptionId: string, date: string) {
  db.update(notificationsSent)
    .set({ snoozed_until: null })
    .where(dayRow(subscriptionId, date))
    .run();
}

// The first open is the one that counts: a later one leaves the stored time as
// it is. Returns false only when the day has no row.
export function recordOpened(subscriptionId: string, date: string, at: number) {
  db.update(notificationsSent)
    .set({ opened_at: at })
    .where(and(dayRow(subscriptionId, date), isNull(notificationsSent.opened_at)))
    .run();
  return getDayRecord(subscriptionId, date) !== undefined;
}

// Same rule as recordOpened: the first dismissal wins.
export function recordDismissed(subscriptionId: string, date: string, at: number) {
  db.update(notificationsSent)
    .set({ dismissed_at: at })
    .where(and(dayRow(subscriptionId, date), isNull(notificationsSent.dismissed_at)))
    .run();
  return getDayRecord(subscriptionId, date) !== undefined;
}
