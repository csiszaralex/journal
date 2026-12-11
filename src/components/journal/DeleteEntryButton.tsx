'use client';

import { useState, useTransition } from 'react';
import { Trash2Icon } from 'lucide-react';
import { toast } from 'sonner';
import { softDeleteEntryAction } from '@/actions/entries';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { Button } from '@/components/ui/button';
import { useI18n } from '@/i18n/provider';
import { actionFailure } from '@/lib/action-result';

interface DeleteEntryButtonProps {
  entryId: string;
  /** Human-readable date (or range) of the entry — as shown on the card. */
  dateLabel: string;
}

/**
 * Trash button + confirmation dialog for an entry card. The card itself is a
 * server component, so the dialog (and its client state) lives here.
 */
export function DeleteEntryButton({ entryId, dateLabel }: DeleteEntryButtonProps) {
  const d = useI18n();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const description = d.entry.delete.description(dateLabel);

  function handleDelete() {
    startTransition(async () => {
      const failure = actionFailure(
        await softDeleteEntryAction({ id: entryId }),
        d.common.unexpectedError,
      );
      setConfirmOpen(false);
      if (failure) toast.error(failure);
    });
  }

  return (
    <>
      <Button
        type='button'
        variant='ghost'
        size='icon'
        className='touch-target size-6 text-destructive hover:bg-destructive/10 hover:text-destructive'
        title={d.common.delete}
        aria-label={d.common.delete}
        onClick={() => setConfirmOpen(true)}
      >
        <Trash2Icon className='size-3' />
      </Button>
      <ConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title={d.entry.delete.title}
        description={
          <>
            {description.before}
            <strong className='font-medium text-foreground'>{description.emphasis}</strong>
            {description.after}
          </>
        }
        confirmLabel={d.common.delete}
        onConfirm={handleDelete}
        pending={pending}
        pendingLabel={d.common.deleting}
      />
    </>
  );
}
