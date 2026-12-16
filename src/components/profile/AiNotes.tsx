'use client';

import { deleteAiNoteAction, moveAiNoteAction } from '@/actions/profile';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { Button } from '@/components/ui/button';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import type { NoteEventView, NoteView } from '@/db/queries/ai-notes';
import { useI18n } from '@/i18n/provider';
import { attemptAction } from '@/lib/action-result';
import { AI_NOTE_KINDS } from '@/lib/ai-notes-config';
import { formatInAppTZ, formatISODay } from '@/lib/date';
import { ChevronRight } from 'lucide-react';
import Link from 'next/link';
import { useState, useTransition } from 'react';
import { toast } from 'sonner';

/**
 * The notes the AI keeps about the user, grouped by kind. Each note shows when
 * it was written and last changed and a collapsible history of its events; the
 * user can move it to their own facts (not an asking tip) or delete it. The
 * list comes from the server page, which revalidates after every change.
 */
export function AiNotes({ notes, enabled }: { notes: NoteView[]; enabled: boolean }) {
  const d = useI18n();
  const t = d.profile.aiNotes;
  const [deleteTarget, setDeleteTarget] = useState<NoteView | null>(null);
  const [busyIds, setBusyIds] = useState<ReadonlySet<string>>(new Set());
  const [, startTransition] = useTransition();

  function run(note: NoteView, call: () => Promise<{ serverError?: string; validationErrors?: unknown } | undefined>) {
    setBusyIds((prev) => new Set(prev).add(note.id));
    startTransition(async () => {
      const failure = await attemptAction(call, d.common);
      if (failure) toast.error(failure);
      setBusyIds((prev) => {
        const next = new Set(prev);
        next.delete(note.id);
        return next;
      });
    });
  }

  return (
    <div className='space-y-3'>
      <div className='space-y-1'>
        <h2 className='text-sm font-medium'>{t.heading}</h2>
        <p className='text-xs text-muted-foreground'>{t.intro}</p>
        {!enabled && (
          <p className='text-xs text-muted-foreground'>
            {t.offHint}{' '}
            <Link href='/settings' className='underline underline-offset-2 hover:text-foreground'>
              {t.offHintLink}
            </Link>
          </p>
        )}
      </div>

      {notes.length === 0 && <p className='text-sm text-muted-foreground'>{t.empty}</p>}

      {AI_NOTE_KINDS.map((kind) => {
        const ofKind = notes.filter((n) => n.kind === kind);
        if (ofKind.length === 0) return null;
        return (
          <section key={kind} className='space-y-2'>
            <h3 className='text-xs font-medium uppercase tracking-wide text-muted-foreground'>{t.kinds[kind]}</h3>
            {ofKind.map((note) => (
              <NoteCard
                key={note.id}
                note={note}
                disabled={busyIds.has(note.id)}
                onMove={() => run(note, () => moveAiNoteAction({ id: note.id }))}
                onDelete={() => setDeleteTarget(note)}
              />
            ))}
          </section>
        );
      })}

      <ConfirmDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
        title={t.deleteTitle}
        description={t.deleteDescription}
        confirmLabel={d.common.delete}
        onConfirm={() => {
          const note = deleteTarget;
          setDeleteTarget(null);
          if (note) run(note, () => deleteAiNoteAction({ id: note.id }));
        }}
      />
    </div>
  );
}

function NoteCard({
  note,
  disabled,
  onMove,
  onDelete,
}: {
  note: NoteView;
  disabled: boolean;
  onMove: () => void;
  onDelete: () => void;
}) {
  const d = useI18n();
  const t = d.profile.aiNotes;
  const when = (ms: number) => formatInAppTZ(ms, d.dates.editedAt, d.dates.locale);

  return (
    <div className='space-y-2 rounded-lg border p-3'>
      <p className='text-sm'>{note.text}</p>
      <p className='text-xs text-muted-foreground'>
        {t.createdAt(when(note.createdAt))}
        {note.updatedAt !== note.createdAt && ` · ${t.modifiedAt(when(note.updatedAt))}`}
      </p>

      <Collapsible>
        <CollapsibleTrigger className='group flex items-center gap-1 text-xs text-muted-foreground transition-colors hover:text-foreground'>
          <ChevronRight className='size-3 transition-transform group-data-[panel-open]:rotate-90' />
          {t.history(note.events.length)}
        </CollapsibleTrigger>
        <CollapsibleContent>
          <ul className='mt-2 space-y-2 border-l pl-3'>
            {note.events.map((event) => (
              <NoteEvent key={event.id} event={event} when={when} />
            ))}
          </ul>
        </CollapsibleContent>
      </Collapsible>

      <div className='flex flex-wrap gap-2'>
        {note.kind !== 'asking' && (
          <Button type='button' variant='outline' size='sm' onClick={onMove} disabled={disabled}>
            {t.moveToFacts}
          </Button>
        )}
        <Button type='button' variant='outline' size='sm' onClick={onDelete} disabled={disabled}>
          {t.delete}
        </Button>
      </div>
    </div>
  );
}

function NoteEvent({ event, when }: { event: NoteEventView; when: (ms: number) => string }) {
  const d = useI18n();
  const t = d.profile.aiNotes;
  const source = event.source;
  const sourceDate = source ? formatISODay(source.entryDate, d.dates.dayShortWithYear, d.dates.locale) : null;

  return (
    <li className='space-y-0.5 text-xs'>
      <p className='text-muted-foreground'>
        <span className='font-medium text-foreground'>{t.ops[event.op]}</span> · {when(event.at)}
      </p>
      <p>{event.text}</p>
      {event.reason && <p className='text-muted-foreground'>{t.reason(event.reason)}</p>}
      {source &&
        sourceDate &&
        (source.deleted ? (
          <p className='text-muted-foreground'>{t.deletedEntry(sourceDate)}</p>
        ) : (
          <Link
            href={`/entry/${source.entryId}`}
            className='text-muted-foreground underline underline-offset-2 hover:text-foreground'
          >
            {t.fromEntry(sourceDate)}
          </Link>
        ))}
    </li>
  );
}
