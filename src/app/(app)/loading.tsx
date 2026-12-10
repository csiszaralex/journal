'use client';

import { Skeleton } from '@/components/ui/skeleton';
import { useI18n } from '@/i18n/provider';

/**
 * Shown at once while a page of the app streams in, so a tap on the nav gives
 * feedback even on a slow connection. A client component only to read the
 * dictionary the layout already provides: the fallback is prefetched, and
 * reading the locale on the server would make it depend on the request.
 */
export default function Loading() {
  const d = useI18n();
  return (
    <div role='status' aria-live='polite' className='space-y-4'>
      <span className='sr-only'>{d.common.loading}</span>
      <Skeleton className='h-6 w-40' />
      <Skeleton className='h-40 w-full rounded-xl' />
      <Skeleton className='h-24 w-full rounded-xl' />
    </div>
  );
}
