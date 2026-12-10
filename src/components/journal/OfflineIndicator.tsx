'use client';

import { useEffect, useSyncExternalStore } from 'react';
import { WifiOffIcon } from 'lucide-react';
import { useI18n } from '@/i18n/provider';
import { CLIENT_QUEUE_FLUSHED_EVENT, flushClientQueue } from '@/lib/offline';
import { SW_FLUSH_MESSAGE } from '@/lib/sw-messages';

function subscribe(cb: () => void) {
  window.addEventListener('online', cb);
  window.addEventListener('offline', cb);
  return () => {
    window.removeEventListener('online', cb);
    window.removeEventListener('offline', cb);
  };
}

function getSnapshot() {
  return !navigator.onLine;
}

function getServerSnapshot() {
  return false;
}

export function OfflineIndicator() {
  const d = useI18n();
  const offline = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);

  useEffect(() => {
    if (offline) return;

    // Tell SW to replay its IndexedDB queue (BackgroundSyncQueue).
    if ('serviceWorker' in navigator && navigator.serviceWorker.controller) {
      navigator.serviceWorker.controller.postMessage({ type: SW_FLUSH_MESSAGE });
    }

    // The client queue is the safety net for when the SW wasn't controlling the
    // page (first load, hard refresh) and never queued the request itself. No
    // reload here: it closed the keyboard and threw away whatever was being typed
    // when the connection came back. The form decides whether to refresh
    // (onQueueFlushed in src/lib/offline.ts).
    void flushClientQueue().then(({ sent }) => {
      if (sent > 0) window.dispatchEvent(new Event(CLIENT_QUEUE_FLUSHED_EVENT));
    });
  }, [offline]);

  if (!offline) return null;

  return (
    <div className='fixed bottom-[calc(4rem+env(safe-area-inset-bottom))] left-0 right-0 z-50 flex items-center justify-center md:bottom-0'>
      <div className='mx-4 mb-4 flex items-center gap-2 rounded-lg border border-yellow-500/30 bg-yellow-500/10 px-3 py-2 text-xs text-yellow-600 dark:text-yellow-400'>
        <WifiOffIcon className='size-3.5 shrink-0' />
        <span>{d.nav.offlineBanner}</span>
      </div>
    </div>
  );
}
