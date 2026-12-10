'use client';

import { useTransition } from 'react';
import { toast } from 'sonner';
import { rollbackVersionAction } from '@/actions/entries';
import { Button } from '@/components/ui/button';
import { useI18n } from '@/i18n/provider';
import { actionFailure } from '@/lib/action-result';

/** Makes one earlier version of an entry its current one, on the history page. */
export function RestoreVersionButton({
  entryId,
  versionNumber,
}: {
  entryId: string;
  versionNumber: number;
}) {
  const d = useI18n();
  const [pending, startTransition] = useTransition();

  function restore() {
    startTransition(async () => {
      const failure = actionFailure(
        await rollbackVersionAction({ entryId, versionNumber }),
        d.common.unexpectedError,
      );
      if (failure) toast.error(failure);
    });
  }

  return (
    <Button
      type='button'
      variant='outline'
      size='xs'
      className='h-6 text-xs'
      disabled={pending}
      onClick={restore}
    >
      {d.history.version.restore}
    </Button>
  );
}
