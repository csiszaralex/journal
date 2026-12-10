'use client';

import type { ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { useI18n } from '@/i18n/provider';

type ConfirmDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: ReactNode;
  description: ReactNode;
  /** The destructive button's label, e.g. `d.common.delete`. */
  confirmLabel: string;
  onConfirm: () => void;
  /** While true the confirm button is disabled and shows `pendingLabel`. */
  pending?: boolean;
  pendingLabel?: string;
};

/**
 * The app's one "are you sure?" dialog: a title, what will be lost, Cancel,
 * and a destructive confirm. The caller owns `open`, so it decides whether a
 * confirm closes the dialog at once or only after its work succeeds.
 */
export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel,
  onConfirm,
  pending = false,
  pendingLabel,
}: ConfirmDialogProps) {
  const d = useI18n();
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent showCloseButton={false}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <DialogClose render={<Button variant='outline' size='sm' />}>{d.common.cancel}</DialogClose>
          <Button size='sm' variant='destructive' disabled={pending} onClick={onConfirm}>
            {pending && pendingLabel ? pendingLabel : confirmLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
