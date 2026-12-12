// What the server sends a device and the service worker reads. Free of server
// imports so src/app/sw.ts can share it.

export type PushPayload =
  | {
      type: 'daily';
      title: string;
      body: string;
      date?: string;
      /** The labels of the notification's buttons, in the device's language. */
      actions?: { write: string; snooze: string };
      /** Whether the reminder may still be postponed (see canSnooze). */
      snoozable?: boolean;
      /** Sent by the preview button in Settings → Devices, not by the schedule. */
      preview?: boolean;
      /** Proves the device's reports about this reminder (reminderToken in
       *  src/lib/reminder-token.ts). Only the scheduled sends carry one. */
      token?: string;
    }
  | { type: 'close'; date: string };

/** The tag a day's reminder is shown under. The `close` push finds it by the
 *  same tag, and a second reminder for the day replaces the first. */
export function notificationTag(date: string): string {
  return `daily-${date}`;
}
