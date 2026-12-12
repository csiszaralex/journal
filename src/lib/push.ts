// web-push 4 is ESM with named exports only; it has no default export.
import { sendNotification, setVapidDetails } from "web-push";
import { countOpenIntentionsForToday } from "@/db/queries/intentions";
import { getStoredLocale } from "@/db/queries/settings";
import { disableSubscription, listSubscriptions } from "@/db/queries/subscriptions";
import { env } from "@/env";
import { dictionaryFor } from "@/i18n/dictionary";
import { DEFAULT_LOCALE, isLocale, type Locale } from "@/i18n/locales";
import { APP_NAME } from "@/lib/brand";
import { pickDailyPrompt } from "@/lib/daily-prompt";
import type { PushPayload } from "@/lib/push-payload";

let vapidConfigured = false;

function ensureVapid() {
  if (vapidConfigured) return;
  setVapidDetails(
    env.VAPID_SUBJECT,
    env.VAPID_PUBLIC_KEY,
    env.VAPID_PRIVATE_KEY
  );
  vapidConfigured = true;
}

export type { PushPayload };

export type SendPushResult =
  | { status: "sent" }
  | { status: "gone"; statusCode: number }
  | { status: "error"; statusCode?: number; message: string };

export async function sendPush(
  subscription: { id: string; endpoint: string; p256dh: string; auth: string },
  payload: PushPayload
): Promise<SendPushResult> {
  ensureVapid();
  try {
    await sendNotification(
      { endpoint: subscription.endpoint, keys: { p256dh: subscription.p256dh, auth: subscription.auth } },
      JSON.stringify(payload)
    );
    return { status: "sent" };
  } catch (err: unknown) {
    const statusCode =
      err && typeof err === "object" && "statusCode" in err && typeof err.statusCode === "number"
        ? err.statusCode
        : undefined;
    if (statusCode === 410 || statusCode === 404) {
      disableSubscription(subscription.id);
      return { status: "gone", statusCode };
    }
    const message =
      err instanceof Error ? err.message : typeof err === "string" ? err : "Unknown push error";
    return { status: "error", statusCode, message };
  }
}

/**
 * Close the day's reminder on every enabled device. `exceptEndpoint` leaves one
 * device out, for the caller whose notification is already closed.
 */
export async function dismissNotificationsForDate(
  date: string,
  options: { exceptEndpoint?: string } = {},
): Promise<void> {
  const subscriptions = listSubscriptions();
  await Promise.allSettled(
    subscriptions
      .filter((sub) => !!sub.enabled && sub.endpoint !== options.exceptEndpoint)
      .map((sub) => sendPush(sub, { type: "close", date }))
  );
}

/**
 * The language a notification to one device should be written in.
 *
 * The app-level setting wins whenever there is one. It is an explicit choice,
 * and a device that subscribed before that choice must not keep being notified
 * in the language it happened to negotiate months earlier.
 *
 * The device's own recorded preference covers the case the setting cannot: an
 * install where nobody has chosen yet. That is the whole reason the column
 * exists — the cron worker has no request to read `Accept-Language` from, so
 * without it a Hungarian browser that never touched the setting would get
 * English notifications forever.
 *
 * The constant is the last resort, for rows written before the column existed.
 */
export function localeForSubscription(subscriptionLocale: string | null): Locale {
  const chosen = getStoredLocale();
  if (chosen) return chosen;
  if (subscriptionLocale !== null && isLocale(subscriptionLocale)) return subscriptionLocale;
  return DEFAULT_LOCALE;
}

/**
 * The daily reminder for one device on one day: the day's prompt plus the count
 * of open intentions, in the language resolved for the device. The worker sends
 * this and the devices page previews it, so the preview is the real message.
 * There is no request to negotiate a language from, so the language falls back
 * to what the device asked for when it subscribed (localeForSubscription).
 * Whether the reminder may still be postponed is the caller's to decide
 * (canSnooze in src/lib/reminder-rule.ts).
 */
export function composeDailyNotification(
  subscription: { locale: string | null },
  date: string,
  options: { snoozable: boolean },
): Extract<PushPayload, { type: "daily" }> {
  const locale = localeForSubscription(subscription.locale);
  const d = dictionaryFor(locale);
  const prompt = pickDailyPrompt(date, locale) ?? d.push.noPrompts;
  return {
    type: "daily",
    title: APP_NAME,
    body: d.push.daily(prompt, countOpenIntentionsForToday(date)),
    date,
    actions: d.push.actions,
    snoozable: options.snoozable,
  };
}
