import { z } from 'zod';
import { SW_QUEUE_FLUSHED_MESSAGE, SW_SIGN_OUT_MESSAGE } from '@/lib/sw-messages';

/** LocalStorage key shared between EntryForm and OfflineIndicator for the client-side pending queue. */
export const OFFLINE_QUEUE_KEY = 'offline_pending_entries';

/** LocalStorage prefix of every EntryForm draft (new day, new summary, edit). */
export const DRAFT_KEY_PREFIX = 'journal_entry_draft:';

/**
 * Sends the client-side queue to /api/sync. Whatever fails stays queued,
 * except what the server marks noRetry.
 * Returns how many bodies were sent and how many remain.
 */
export async function flushClientQueue(): Promise<{ sent: number; remaining: number }> {
  const raw = localStorage.getItem(OFFLINE_QUEUE_KEY);
  if (!raw) return { sent: 0, remaining: 0 };
  let pending: string[];
  try {
    const parsed = z.string().array().safeParse(JSON.parse(raw));
    if (!parsed.success) return { sent: 0, remaining: 0 };
    pending = parsed.data;
  } catch {
    return { sent: 0, remaining: 0 };
  }

  const remaining: string[] = [];
  for (const body of pending) {
    try {
      const res = await fetch('/api/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body,
      });
      // A body the server refuses for good (noRetry: invalid, or its entry is
      // gone) would otherwise be resent on every reconnect forever.
      if (!res.ok) {
        const refused = await res
          .json()
          .then((data: { noRetry?: boolean }) => data.noRetry === true)
          .catch(() => false);
        if (!refused) remaining.push(body);
      }
    } catch {
      remaining.push(body);
    }
  }

  if (remaining.length === 0) {
    localStorage.removeItem(OFFLINE_QUEUE_KEY);
  } else {
    localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(remaining));
  }
  return { sent: pending.length - remaining.length, remaining: remaining.length };
}

/** Window event OfflineIndicator fires after it sent the client-side queue. */
export const CLIENT_QUEUE_FLUSHED_EVENT = 'journal:client-queue-flushed';

/**
 * Calls back whenever queued saves have reached the server, from either queue:
 * the service worker's (a message) or the client-side one (a window event).
 * Returns the unsubscribe function.
 */
export function onQueueFlushed(callback: () => void): () => void {
  const onSwMessage = (event: MessageEvent) => {
    if (event.data?.type === SW_QUEUE_FLUSHED_MESSAGE) callback();
  };
  navigator.serviceWorker?.addEventListener('message', onSwMessage);
  window.addEventListener(CLIENT_QUEUE_FLUSHED_EVENT, callback);
  return () => {
    navigator.serviceWorker?.removeEventListener('message', onSwMessage);
    window.removeEventListener(CLIENT_QUEUE_FLUSHED_EVENT, callback);
  };
}

const SW_REPLY_TIMEOUT_MS = 5000;

function askServiceWorkerToClean(): Promise<void> {
  const controller = navigator.serviceWorker?.controller;
  if (!controller) return Promise.resolve();
  return new Promise((resolve) => {
    const channel = new MessageChannel();
    const timer = setTimeout(resolve, SW_REPLY_TIMEOUT_MS);
    channel.port1.onmessage = () => {
      clearTimeout(timer);
      resolve();
    };
    controller.postMessage({ type: SW_SIGN_OUT_MESSAGE }, [channel.port2]);
  });
}

/**
 * Runs before a sign-out so the diary does not stay readable on the device:
 * queued entries are sent first, then the service worker drops the cached
 * pages and API responses. Entries that still cannot be sent stay queued:
 * losing a diary entry is worse than leaving it on the device.
 * Drafts are removed only when keepDrafts is false (a manual sign-out); an
 * inactivity sign-out keeps them, so half-written text survives it.
 */
export async function clearPrivateDeviceData({ keepDrafts }: { keepDrafts: boolean }) {
  try {
    await flushClientQueue();
    await askServiceWorkerToClean();
    if (!keepDrafts) {
      for (const key of Object.keys(localStorage)) {
        if (key.startsWith(DRAFT_KEY_PREFIX)) localStorage.removeItem(key);
      }
    }
  } catch {
    // Signing out must not depend on the cleanup succeeding.
  }
}
