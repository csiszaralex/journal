/// <reference lib="webworker" />
import { defaultCache } from '@serwist/next/worker';
import type { PrecacheEntry, SerwistGlobalConfig } from 'serwist';
import { BackgroundSyncQueue, NetworkOnly, Serwist } from 'serwist';
import { APP_NAME } from '@/lib/brand';
import { notificationTag } from '@/lib/push-payload';
import { SW_FLUSH_MESSAGE, SW_QUEUE_FLUSHED_MESSAGE, SW_SIGN_OUT_MESSAGE } from '@/lib/sw-messages';

declare global {
  interface WorkerGlobalScope extends SerwistGlobalConfig {
    __SW_MANIFEST: (PrecacheEntry | string)[] | undefined;
  }
}

declare const self: ServiceWorkerGlobalScope;

// Use BackgroundSyncQueue directly so we can call replayRequests() from the
// message handler — BackgroundSyncPlugin wraps this class but doesn't expose
// the instance, and two instances with the same name would throw.
// Tells open pages that queued saves reached the server, so a form still
// showing "queued" can refresh (see onQueueFlushed in src/lib/offline.ts).
async function notifyQueueFlushed() {
  const pages = await self.clients.matchAll({ type: 'window' });
  for (const page of pages) page.postMessage({ type: SW_QUEUE_FLUSHED_MESSAGE });
}

// replayRequests throws while anything is still failing, so a notice is sent
// only after the whole queue went through.
async function replayAndNotify(queue: BackgroundSyncQueue) {
  const before = (await queue.getAll()).length;
  await queue.replayRequests();
  if (before > 0) await notifyQueueFlushed();
}

const syncQueue = new BackgroundSyncQueue('journal-queue', {
  maxRetentionTime: 24 * 60,
  onSync: ({ queue }) => replayAndNotify(queue),
});

const serwist = new Serwist({
  precacheEntries: self.__SW_MANIFEST ?? [],
  skipWaiting: true,
  clientsClaim: true,
  navigationPreload: true,
  runtimeCaching: [
    {
      // Serwist registers a route for GET unless told otherwise, and the method
      // check inside the matcher does not change that: without this line the
      // route never ran and no offline save reached the queue.
      method: 'POST',
      matcher: ({ url }) => url.pathname.startsWith('/api/sync'),
      // A save that cannot reach the server is queued, and the page is told so
      // with { ok: true, offline: true } (EntryForm's handleOfflineSaved). Letting
      // the network error through instead showed an error for a save that was in
      // fact queued, and a retry then queued it twice.
      handler: async ({ request }) => {
        const queued = request.clone();
        try {
          return await fetch(request);
        } catch {
          await syncQueue.pushRequest({ request: queued });
          return Response.json({ ok: true, offline: true }, { status: 202 });
        }
      },
    },
    {
      // Kept recordings and their audio are private: defaultCache's GET rule
      // for /api/ (NetworkFirst into the `apis` cache) would keep a copy.
      matcher: ({ sameOrigin, url }) => sameOrigin && url.pathname.startsWith('/api/recordings/'),
      handler: new NetworkOnly(),
    },
    ...defaultCache,
  ],
  fallbacks: {
    entries: [
      {
        url: '/~offline',
        matcher({ request }) {
          return request.destination === 'document';
        },
      },
    ],
  },
});

serwist.addEventListeners();

// Every runtime cache that can hold a private page or API response; the
// precache and the static-asset caches hold only the app's own build output.
const PRIVATE_CACHE_NAMES = ['pages', 'pages-rsc', 'pages-rsc-prefetch', 'others', 'apis', 'next-data'];

async function signOutCleanup(): Promise<number> {
  try {
    await syncQueue.replayRequests();
  } catch {
    // A failed replay puts the request back in the queue; it is kept there.
  }
  await Promise.all(PRIVATE_CACHE_NAMES.map((name) => caches.delete(name)));
  return (await syncQueue.getAll()).length;
}

self.addEventListener('message', (event) => {
  if (event.data?.type === SW_FLUSH_MESSAGE) {
    event.waitUntil(replayAndNotify(syncQueue).catch(() => {}));
  }
  if (event.data?.type === SW_SIGN_OUT_MESSAGE) {
    event.waitUntil(
      signOutCleanup().then((remaining) => event.ports[0]?.postMessage({ remaining })),
    );
  }
});

// ── Push notifications ────────────────────────────────────────────────────

self.addEventListener('push', (event) => {
  const data = event.data?.json() ?? { type: 'daily', title: APP_NAME, body: '' };

  if (data.type === 'close' && data.date) {
    event.waitUntil(
      self.registration.getNotifications({ tag: notificationTag(data.date) }).then((ns) => {
        ns.forEach((n) => n.close());
      }),
    );
    return;
  }

  event.waitUntil(
    showReminder({
      url: '/',
      title: data.title ?? APP_NAME,
      body: data.body ?? '',
      date: data.date ?? null,
      preview: !!data.preview,
      token: data.token ?? null,
      labels: data.actions ?? null,
      snoozable: !!data.snoozable,
    }),
  );
});

// TypeScript's lib.webworker drops `actions` from NotificationOptions, though
// the Notifications spec defines it for persistent notifications.
interface NotificationAction {
  action: string;
  title: string;
}
interface NotificationOptionsWithActions extends NotificationOptions {
  actions?: NotificationAction[];
}

// Everything a reminder was shown with, kept on the notification so that a
// failed snooze can show the same reminder again.
interface ReminderData {
  url: string;
  title: string;
  body: string;
  date: string | null;
  preview?: boolean;
  /** The token from the push (src/lib/reminder-token.ts); null on a preview,
   *  a test push and a notification shown before tokens existed. */
  token?: string | null;
  /** The button labels; null on a test push, which gets no buttons. */
  labels?: { write: string; snooze: string } | null;
  snoozable?: boolean;
}

function showReminder(data: ReminderData) {
  // Snooze is offered only while the server still allows it (canSnooze).
  const actions: NotificationAction[] = [];
  if (data.labels) {
    actions.push({ action: 'write', title: data.labels.write });
    if (data.snoozable) actions.push({ action: 'snooze', title: data.labels.snooze });
  }
  const options: NotificationOptionsWithActions = {
    body: data.body,
    icon: '/icons/192.png',
    badge: '/icons/badge.png',
    tag: data.date ? notificationTag(data.date) : undefined,
    data,
    ...(actions.length > 0 && { actions }),
  };
  return self.registration.showNotification(data.title, options);
}

type ReminderEvent = 'opened' | 'snoozed' | 'dismissed';

/** What a report about the day's reminder needs; see reportable. */
type Reportable = { date: string; token: string };

// Tells the server what this device did with the day's reminder (see
// src/app/api/push/reminder/route.ts). The push endpoint identifies the device;
// without a subscription there is nothing to report against. Resolves to
// whether the server took the event ({ ok: true }).
async function postReminderEvent(action: ReminderEvent, { date, token }: Reportable): Promise<boolean> {
  try {
    const endpoint = (await self.registration.pushManager.getSubscription())?.endpoint;
    if (!endpoint) return false;
    const res = await fetch('/api/push/reminder', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, date, endpoint, token }),
    });
    if (!res.ok) return false;
    const body: unknown = await res.json();
    return typeof body === 'object' && body !== null && (body as { ok?: unknown }).ok === true;
  } catch {
    return false;
  }
}

// Only a scheduled reminder carries a token, and the server takes no report
// without one: a preview from Settings → Devices, a test push and a
// notification shown before tokens existed are not reported.
function reportable(data: ReminderData | null): Reportable | null {
  if (!data || data.preview || !data.date || !data.token) return null;
  return { date: data.date, token: data.token };
}

// A snooze the server did not take (network error, error status, or a refusal
// such as the limit) would otherwise lose the reminder for the day: the
// notification is already closed. It comes back as it was, with only the write
// button, and marked so that it is not offered again.
async function snoozeOrShowAgain(data: ReminderData, report: Reportable) {
  if (await postReminderEvent('snoozed', report)) return;
  await showReminder({ ...data, snoozable: false });
}

// Brings an already open app window to the front instead of stacking a new one
// on every tap; opens one only when none is open.
async function focusOrOpen(url: string) {
  const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
  const open = windows.find((w) => new URL(w.url).origin === self.location.origin);
  if (open) {
    await open.focus();
    if (new URL(open.url).pathname !== url) await open.navigate(url).catch(() => {});
    return;
  }
  await self.clients.openWindow(url);
}

self.addEventListener('notificationclick', (event) => {
  const data = event.notification.data as ReminderData | null;
  const report = reportable(data);
  // close() from script does not fire notificationclose (Notifications spec,
  // "handle close events": only a close by the end user does), so a click is
  // not also reported as a dismissal.
  event.notification.close();

  if (event.action === 'snooze') {
    if (data && report) event.waitUntil(snoozeOrShowAgain(data, report));
    return;
  }

  // A failed open or dismissal report is let go: the person is in the app.
  event.waitUntil(
    Promise.all([
      focusOrOpen(data?.url ?? '/'),
      report ? postReminderEvent('opened', report) : Promise.resolve(),
    ]),
  );
});

self.addEventListener('notificationclose', (event) => {
  const report = reportable(event.notification.data as ReminderData | null);
  if (report) event.waitUntil(postReminderEvent('dismissed', report));
});

