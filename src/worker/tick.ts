import { journalDayOf } from "@/lib/date";
import { atReminderTime, canSnooze, dueReminder } from "@/lib/reminder-rule";
import { hasDailyEntryOn } from "../db/queries/entries";
import {
  listSubscriptions,
  getDayRecord,
  recordNotificationSent,
  clearSnooze,
} from "../db/queries/subscriptions";
import { sendPush, composeDailyNotification } from "../lib/push";
import { reminderToken } from "../lib/reminder-token";

/**
 * One minute of the worker: send every device the reminder that is due now,
 * either its fixed daily time or a snooze that has come due. Split from
 * index.ts so tests can call it without starting the cron.
 */
export async function tick(now: Date): Promise<void> {
  const subscriptions = listSubscriptions();
  // The device's clock decides WHEN to remind (reminder-rule); the journal day
  // decides WHICH day the reminder is about, so "already written today" is
  // judged by the same day the entries are stored under.
  const date = journalDayOf(now);
  const dayHasEntry = hasDailyEntryOn(date);
  let matched = 0;

  for (const sub of subscriptions) {
    if (!sub.enabled) continue;

    const record = getDayRecord(sub.id, date);
    const due = dueReminder(sub, record, now, dayHasEntry);

    if (due === "none") {
      // Skips are logged only at the fixed time: any other minute with
      // nothing due is the normal case.
      if (!atReminderTime(sub, now)) continue;
      matched++;
      if (record) {
        console.log(JSON.stringify({ evt: "tick.skip", reason: "already-sent", sub: sub.id, label: sub.device_label, date }));
      } else if (dayHasEntry) {
        console.log(JSON.stringify({ evt: "tick.skip", reason: "entry-exists", sub: sub.id, label: sub.device_label, date }));
      }
      continue;
    }

    matched++;
    const snoozed = due === "snoozed";
    // The fixed reminder has no record yet, so it starts with every snooze
    // free; it is still not snoozable when an hour later is already the next
    // journal day.
    const snoozable = snoozed ? canSnooze(record, date, now) : canSnooze({ snooze_count: 0 }, date, now);

    try {
      // The token is added here, not in composeDailyNotification, so the
      // preview from Settings → Devices carries none and cannot touch the
      // day's record.
      const payload = { ...composeDailyNotification(sub, date, { snoozable }), token: reminderToken(sub.id, date) };
      const result = await sendPush(sub, payload);
      if (result.status === "sent") {
        if (!snoozed) recordNotificationSent(sub.id, date);
        console.log(JSON.stringify({ evt: "tick.sent", sub: sub.id, label: sub.device_label, date, ...(snoozed && { snoozed: true }) }));
      } else if (result.status === "gone") {
        console.warn(JSON.stringify({ evt: "tick.gone", sub: sub.id, label: sub.device_label, statusCode: result.statusCode }));
      } else {
        console.error(JSON.stringify({ evt: "tick.error", sub: sub.id, label: sub.device_label, statusCode: result.statusCode, message: result.message }));
      }
    } catch (err) {
      console.error(JSON.stringify({ evt: "tick.exception", sub: sub.id, message: err instanceof Error ? err.message : String(err) }));
    } finally {
      // A snooze is one attempt: cleared whatever the outcome, so a failing
      // device is not retried every minute for the rest of the day.
      if (snoozed) clearSnooze(sub.id, date);
    }
  }

  if (matched === 0 && now.getSeconds() < 5) {
    // Lightweight heartbeat — one log per minute, but only when the minute rolls over.
    console.log(JSON.stringify({ evt: "tick.idle", enabled: subscriptions.filter(s => s.enabled).length }));
  }
}
