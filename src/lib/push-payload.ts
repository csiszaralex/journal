// What the server sends a device and the service worker reads. Free of server
// imports so src/app/sw.ts can share it.

export type PushPayload =
  | { type: 'daily'; title: string; body: string; date?: string }
  | { type: 'close'; date: string };

/** The tag a day's reminder is shown under. The `close` push finds it by the
 *  same tag, and a second reminder for the day replaces the first. */
export function notificationTag(date: string): string {
  return `daily-${date}`;
}
