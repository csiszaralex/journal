'use client';

import { useRef, type ReactNode } from 'react';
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
  /**
   * For a confirm reached from the keyboard: the confirm button has initial
   * focus, so Enter confirms. After a confirm, focus does not go back to where
   * the dialog was opened from: the confirmed action usually removes or
   * replaces that element, and base-ui would then fall back to an element
   * focused earlier, possibly anywhere on the page. It goes to
   * `focusAfterConfirm()` instead, or, without one, stays on the body for the
   * caller to place. Cancelling returns focus as usual. Expects the caller to
   * close the dialog on confirm. `focusAfterConfirm` is called while the popup
   * unmounts, before the refs of elements mounted in the same commit are
   * attached: it may only return an element that was already on screen.
   */
  focusConfirm?: boolean;
  focusAfterConfirm?: () => HTMLElement | null;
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
  focusConfirm = false,
  focusAfterConfirm,
}: ConfirmDialogProps) {
  const d = useI18n();
  const confirmRef = useRef<HTMLButtonElement>(null);
  // Whether this close came from the confirm button; read once by finalFocus,
  // which base-ui calls in a layout-effect cleanup while the popup unmounts
  // (the focus itself is moved a microtask later).
  const confirmedRef = useRef(false);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        showCloseButton={false}
        initialFocus={focusConfirm ? confirmRef : undefined}
        finalFocus={
          focusConfirm
            ? () => {
                const confirmed = confirmedRef.current;
                confirmedRef.current = false;
                if (!confirmed) return true;
                // base-ui reads null as "use the default", so no target means false.
                return focusAfterConfirm?.() ?? false;
              }
            : undefined
        }
      >
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <DialogClose render={<Button variant='outline' size='sm' />}>{d.common.cancel}</DialogClose>
          <Button
            ref={confirmRef}
            size='sm'
            variant='destructive'
            disabled={pending}
            onClick={() => {
              confirmedRef.current = true;
              onConfirm();
            }}
          >
            {pending && pendingLabel ? pendingLabel : confirmLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
