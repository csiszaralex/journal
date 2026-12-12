/// <reference lib="webworker" />
import { defaultCache } from '@serwist/next/worker';
import type { PrecacheEntry, SerwistGlobalConfig } from 'serwist';
import { BackgroundSyncQueue, Serwist } from 'serwist';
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

  // A test push carries no labels and gets no buttons. Snooze is offered only
  // while the server still allows it (canSnooze).
  const actions: NotificationAction[] = [];
  if (data.actions) {
    actions.push({ action: 'write', title: data.actions.write });
    if (data.snoozable) actions.push({ action: 'snooze', title: data.actions.snooze });
  }

  const options: NotificationOptionsWithActions = {
    body: data.body ?? '',
    icon: '/icons/192.png',
    badge: '/icons/badge.png',
    tag: data.date ? notificationTag(data.date) : undefined,
    data: { url: '/', date: data.date ?? null, preview: !!data.preview },
    ...(actions.length > 0 && { actions }),
  };
  event.waitUntil(self.registration.showNotification(data.title ?? APP_NAME, options));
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

interface ReminderData {
  url: string;
  date: string | null;
  preview?: boolean;
}

type ReminderEvent = 'opened' | 'snoozed' | 'dismissed';

// Tells the server what this device did with the day's reminder (see
// src/app/api/push/reminder/route.ts). The push endpoint identifies the device;
// without a subscription there is nothing to report against.
async function postReminderEvent(action: ReminderEvent, date: string) {
  try {
    const endpoint = (await self.registration.pushManager.getSubscription())?.endpoint;
    if (!endpoint) return;
    await fetch('/api/push/reminder', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, date, endpoint }),
    });
  } catch {
    // A network error loses the event (an error status is ignored the same
    // way); the notification itself is handled either way.
  }
}

// A preview from Settings → Devices and a test push without a date must not
// touch the day's reminder record.
function reportableDate(data: ReminderData | null): string | null {
  if (!data || data.preview) return null;
  return data.date;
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
  const date = reportableDate(data);
  // close() from script does not fire notificationclose (Notifications spec,
  // "handle close events": only a close by the end user does), so a click is
  // not also reported as a dismissal.
  event.notification.close();

  if (event.action === 'snooze') {
    if (date) event.waitUntil(postReminderEvent('snoozed', date));
    return;
  }

  event.waitUntil(
    Promise.all([
      focusOrOpen(data?.url ?? '/'),
      date ? postReminderEvent('opened', date) : Promise.resolve(),
    ]),
  );
});

self.addEventListener('notificationclose', (event) => {
  const date = reportableDate(event.notification.data as ReminderData | null);
  if (date) event.waitUntil(postReminderEvent('dismissed', date));
});

