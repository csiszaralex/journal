'use client';

import { deleteRecordingAction, retranscribeRecordingAction } from '@/actions/recordings';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { Button } from '@/components/ui/button';
import { useI18n } from '@/i18n/provider';
import { actionFailure, attemptAction } from '@/lib/action-result';
import type { RecordingSource } from '@/lib/recordings/config';
import { transcribeFailureMessage } from '@/lib/recordings/transcribe-failure';
import { LoaderIcon } from 'lucide-react';
import { useState, useTransition } from 'react';
import { toast } from 'sonner';

/** What the recordings page sends for one recording: no paths, no mime. */
export type RecordingView = {
  id: string;
  /** 'text' for the entry's main field, otherwise the question itself. */
  field: string;
  source: RecordingSource;
  audioMs: number | null;
  transcript: string | null;
  retranscript: string | null;
  /** False when the row's audio file is gone. */
  hasAudio: boolean;
};

/** A length in milliseconds as m:ss, e.g. 75_000 → "1:15". */
function formatLength(ms: number): string {
  const total = Math.round(ms / 1000);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

/**
 * One kept recording: its field, source and length, the player (or a note
 * that the audio is gone), the first transcript with the latest re-run beside
 * it, and the buttons to transcribe it again or delete it. Both actions
 * revalidate the page; the new transcript is also shown at once from the
 * action's answer.
 */
export function RecordingItem({ recording }: { recording: RecordingView }) {
  const d = useI18n();
  const t = d.recordings;
  const [retranscript, setRetranscript] = useState<string | null>(null);
  const [transcribing, setTranscribing] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [deleting, startDelete] = useTransition();

  const fieldLabel = recording.field === 'text' ? d.entry.form.textLabel(false) : recording.field;
  const shownRetranscript = retranscript ?? recording.retranscript;
  const busy = transcribing || deleting;

  async function transcribeAgain() {
    setTranscribing(true);
    let result: Awaited<ReturnType<typeof retranscribeRecordingAction>>;
    try {
      result = await retranscribeRecordingAction({ id: recording.id });
    } catch {
      toast.error(d.common.networkError);
      return;
    } finally {
      setTranscribing(false);
    }
    const outcome = result?.data;
    const failure = actionFailure(result, d.common.unexpectedError);
    if (failure || !outcome) toast.error(failure ?? d.common.unexpectedError);
    else if (outcome.ok) setRetranscript(outcome.text);
    else toast.error(transcribeFailureMessage(d.errors.api, outcome.reason));
  }

  function remove() {
    startDelete(async () => {
      const failure = await attemptAction(() => deleteRecordingAction({ id: recording.id }), d.common);
      if (failure) toast.error(failure);
      else setConfirmOpen(false);
    });
  }

  return (
    <div className='space-y-3 rounded-lg border p-3'>
      <p className='text-xs text-muted-foreground'>
        <span className='font-medium text-foreground'>{fieldLabel}</span>
        {' · '}
        {t.sources[recording.source]}
        {recording.audioMs !== null && ` · ${formatLength(recording.audioMs)}`}
      </p>

      {recording.hasAudio ? (
        <audio
          controls
          preload='none'
          src={`/api/recordings/${recording.id}/audio`}
          className='w-full'
        />
      ) : (
        <p className='text-sm text-muted-foreground'>{t.audioMissing}</p>
      )}

      <div className='grid gap-3 sm:grid-cols-2'>
        <div className='space-y-1'>
          <p className='text-xs font-medium text-muted-foreground'>{t.transcript}</p>
          {/* An empty transcript (silence, nothing heard) reads the same as none. */}
          <p className='whitespace-pre-wrap text-sm'>{recording.transcript || t.noTranscript}</p>
        </div>
        {shownRetranscript !== null && (
          <div className='space-y-1'>
            <p className='text-xs font-medium text-muted-foreground'>{t.retranscript}</p>
            <p className='whitespace-pre-wrap text-sm'>{shownRetranscript || t.noTranscript}</p>
          </div>
        )}
      </div>

      <div className='flex flex-wrap gap-2'>
        <Button
          type='button'
          variant='outline'
          size='sm'
          onClick={transcribeAgain}
          disabled={busy || !recording.hasAudio}
        >
          {transcribing && <LoaderIcon className='animate-spin' />}
          {transcribing ? d.dictation.transcribing : t.retranscribe}
        </Button>
        <Button type='button' variant='outline' size='sm' onClick={() => setConfirmOpen(true)} disabled={busy}>
          {d.common.delete}
        </Button>
      </div>

      <ConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title={t.deleteTitle}
        description={t.deleteDescription}
        confirmLabel={d.common.delete}
        onConfirm={remove}
        pending={deleting}
        pendingLabel={d.common.deleting}
      />
    </div>
  );
}
