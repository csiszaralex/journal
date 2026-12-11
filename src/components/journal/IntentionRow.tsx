'use client';

import { ConfirmDialog } from '@/components/confirm-dialog';
import { useState, useTransition } from 'react';
import { MoreHorizontalIcon, Undo2Icon } from 'lucide-react';
import { Checkbox } from '@/components/ui/checkbox';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  completeIntentionAction,
  dropIntentionAction,
  reopenIntentionAction,
  deleteIntentionAction,
} from '@/actions/intentions';
import type { Intention } from '@/db/queries/intentions';
import { useI18n } from '@/i18n/provider';
import { attemptAction } from '@/lib/action-result';
import { toast } from 'sonner';
import { daysBetweenISO, formatISODay } from '@/lib/date';
import { CategoryChip } from './CategoryChip';

export type IntentionRowProps = {
  intention: Intention;
  todayISO: string;
  categoryColors?: Record<string, string>;
};

export function IntentionRow({
  intention,
  todayISO,
  categoryColors,
}: IntentionRowProps) {
  const d = useI18n();
  const [pending, startTransition] = useTransition();
  // The dialog lives outside the dropdown menu: picking a menu item closes the
  // menu, which would tear down a dialog nested inside it before it can open.
  const [confirmOpen, setConfirmOpen] = useState(false);
  const isOpen = intention.status === 'open';
  const overdueDays =
    intention.due_date && intention.due_date < todayISO
      ? daysBetweenISO(intention.due_date, todayISO)
      : 0;

  /** Runs one of the row's actions and says so when it fails. */
  async function run(call: Parameters<typeof attemptAction>[0]): Promise<boolean> {
    const failure = await attemptAction(call, d.common);
    if (failure) toast.error(failure);
    return failure === null;
  }

  function reopen() {
    startTransition(async () => {
      await run(() => reopenIntentionAction({ id: intention.id }));
    });
  }

  // Ticking completes; unticking a completed or dropped one reopens it. On the
  // home page an open-only list drops the row once it is done, so the toast's
  // undo is the way back there.
  function onToggle(checked: boolean) {
    if (!checked) {
      if (!isOpen) reopen();
      return;
    }
    if (!isOpen) return;
    startTransition(async () => {
      if (await run(() => completeIntentionAction({ id: intention.id }))) {
        toast.success(d.intentions.row.completed(intention.text), {
          action: { label: d.common.undo, onClick: reopen },
        });
      }
    });
  }

  function onDeleteConfirmed() {
    startTransition(async () => {
      if (await run(() => deleteIntentionAction({ id: intention.id }))) setConfirmOpen(false);
    });
  }

  return (
    <div className="flex items-start gap-3 py-2">
      <Checkbox
        checked={!isOpen}
        disabled={pending}
        onCheckedChange={onToggle}
        aria-label={d.intentions.row.complete}
      />
      <div className="flex-1 min-w-0">
        <div
          className={
            isOpen
              ? 'text-sm'
              : 'text-sm text-muted-foreground line-through'
          }
        >
          {intention.category && (
            <CategoryChip
              name={intention.category}
              colors={categoryColors}
              className="mr-1.5 align-middle"
            />
          )}
          {intention.text}
        </div>
        <div className="flex gap-2 text-xs text-muted-foreground mt-0.5">
          {intention.due_date && (
            <span>
              {d.intentions.row.dueLabel(
                formatISODay(intention.due_date, d.dates.dayInput, d.dates.locale),
                overdueDays,
              )}
            </span>
          )}
        </div>
      </div>
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <Button
              variant="ghost"
              size="icon"
              disabled={pending}
              aria-label={d.intentions.row.actions}
            />
          }
        >
          <MoreHorizontalIcon className="h-4 w-4" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {isOpen ? (
            <>
              <DropdownMenuItem
                onClick={() =>
                  startTransition(async () => {
                    await run(() => dropIntentionAction({ id: intention.id }));
                  })
                }
              >
                {d.intentions.row.drop}
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => setConfirmOpen(true)}>
                {d.common.delete}
              </DropdownMenuItem>
            </>
          ) : (
            <>
              <DropdownMenuItem onClick={reopen}>
                <Undo2Icon className="h-4 w-4 mr-2" /> {d.intentions.row.reopen}
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => setConfirmOpen(true)}>
                {d.common.delete}
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      <ConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title={d.intentions.row.delete.title}
        description={d.intentions.row.delete.description(intention.text)}
        confirmLabel={d.common.delete}
        onConfirm={onDeleteConfirmed}
        pending={pending}
        pendingLabel={d.common.deleting}
      />
    </div>
  );
}
