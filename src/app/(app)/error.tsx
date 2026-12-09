'use client';

import { useEffect } from 'react';
import { Button } from '@/components/ui/button';
import { useI18n } from '@/i18n/provider';

// Without this, a failed render or a server action that throws in a transition
// (offline, a dropped connection) showed Next's default English error screen.
// It sits inside the (app) layout, so the navigation and the dictionary stay.
export default function AppError({ error, retry }: { error: unknown; retry: () => void }) {
  const d = useI18n();

  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <div className='space-y-3 py-10 text-center'>
      <h1 className='text-lg font-semibold'>{d.common.errorPageTitle}</h1>
      <p className='text-sm text-muted-foreground'>{d.common.errorPageBody}</p>
      <Button onClick={() => retry()}>{d.common.retry}</Button>
    </div>
  );
}
