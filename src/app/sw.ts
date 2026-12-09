/// <reference lib="webworker" />
import { defaultCache } from '@serwist/next/worker';
import type { PrecacheEntry, SerwistGlobalConfig } from 'serwist';
import { BackgroundSyncQueue, NetworkOnly, Serwist } from 'serwist';
import { SW_FLUSH_MESSAGE, SW_SIGN_OUT_MESSAGE } from '@/lib/sw-messages';

declare global {
  interface WorkerGlobalScope extends SerwistGlobalConfig {
    __SW_MANIFEST: (PrecacheEntry | string)[] | undefined;
  }
}

declare const self: ServiceWorkerGlobalScope;

// Use BackgroundSyncQueue directly so we can call replayRequests() from the
// message handler — BackgroundSyncPlugin wraps this class but doesn't expose
// the instance, and two instances with the same name would throw.
const syncQueue = new BackgroundSyncQueue('journal-queue', {
  maxRetentionTime: 24 * 60,
});

const serwist = new Serwist({
  precacheEntries: self.__SW_MANIFEST ?? [],
  skipWaiting: true,
  clientsClaim: true,
  navigationPreload: true,
  runtimeCaching: [
    {
      matcher: ({ request, url }) =>
        request.method === 'POST' && url.pathname.startsWith('/api/sync'),
      handler: new NetworkOnly({
        plugins: [
          {
            fetchDidFail: async ({ request }) => {
              await syncQueue.pushRequest({ request });
            },
          },
        ],
      }),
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
    event.waitUntil(syncQueue.replayRequests());
  }
  if (event.data?.type === SW_SIGN_OUT_MESSAGE) {
    event.waitUntil(
      signOutCleanup().then((remaining) => event.ports[0]?.postMessage({ remaining })),
    );
  }
});

// ── Push notifications ────────────────────────────────────────────────────

self.addEventListener('push', (event) => {
  const data = event.data?.json() ?? { type: 'daily', title: 'Journal', body: '' };

  if (data.type === 'close' && data.date) {
    event.waitUntil(
      self.registration.getNotifications({ tag: `daily-${data.date}` }).then((ns) => {
        ns.forEach((n) => n.close());
      }),
    );
    return;
  }

  event.waitUntil(
    self.registration.showNotification(data.title ?? 'Journal', {
      body: data.body ?? '',
      icon: '/icons/192.png',
      badge: '/icons/badge.png',
      tag: data.date ? `daily-${data.date}` : undefined,
      data: { url: '/', date: data.date ?? null },
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  const { url, date } = event.notification.data as { url: string; date: string | null };
  event.notification.close();
  event.waitUntil(
    Promise.all([
      self.clients.openWindow(url),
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

