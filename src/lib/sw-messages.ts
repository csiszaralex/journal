// Messages the page sends the service worker (src/app/sw.ts). Kept apart from
// src/lib/offline.ts so the worker bundle does not pull in its dependencies.

/** Replay the background-sync queue. */
export const SW_FLUSH_MESSAGE = 'flush-pending';
/** Replay the queue, then clear the private runtime caches; the reply says how many requests are still queued. */
export const SW_SIGN_OUT_MESSAGE = 'sign-out-cleanup';
