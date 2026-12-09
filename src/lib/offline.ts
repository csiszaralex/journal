import { z } from 'zod';
import { SW_SIGN_OUT_MESSAGE } from '@/lib/sw-messages';

/** LocalStorage key shared between EntryForm and OfflineIndicator for the client-side pending queue. */
export const OFFLINE_QUEUE_KEY = 'offline_pending_entries';

/** LocalStorage prefix of every EntryForm draft (new day, new summary, edit). */
export const DRAFT_KEY_PREFIX = 'journal_entry_draft:';

/**
 * Sends the client-side queue to /api/sync. Whatever fails stays queued.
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
      if (!res.ok) remaining.push(body);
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
