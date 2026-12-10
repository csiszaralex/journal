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

  event.waitUntil(
    self.registration.showNotification(data.title ?? APP_NAME, {
      body: data.body ?? '',
      icon: '/icons/192.png',
      badge: '/icons/badge.png',
      tag: data.date ? notificationTag(data.date) : undefined,
      data: { url: '/', date: data.date ?? null },
    }),
  );
});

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
  const { url, date } = event.notification.data as { url: string; date: string | null };
  event.notification.close();
  event.waitUntil(
    Promise.all([
      focusOrOpen(url),
      date
        ? fetch('/api/push/dismiss', {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ date }),
          }).catch(() => {})
        : Promise.resolve(),
    ]),
  );
});

