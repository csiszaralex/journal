'use client';

import { LoaderIcon, Mic, RotateCcw, Square, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useI18n } from '@/i18n/provider';
import { cn } from '@/lib/utils';
import type { DictationControls } from './useDictationField';

function formatElapsed(ms: number): string {
  const total = Math.floor(ms / 1000);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

/**
 * The in-field dictation controls: the mic button, and while recording the
 * elapsed time, after a failed upload retry and discard. Idle shows the mic
 * alone; otherwise the controls sit in a pill that grows leftward from the
 * mic, with its own background because it floats over the field's text.
 * Only presents useDictationField's controls; the field owns the logic and
 * the preview.
 */
export function DictationButton({ state, elapsedMs, onStart, onStop, onRetry, onDismiss }: DictationControls) {
  const d = useI18n();
  const recording = state === 'recording';
  const transcribing = state === 'transcribing';
  // A kept recording is retried or discarded before a new one can start.
  const failed = state === 'failed';
  const label = recording ? d.dictation.stop : transcribing ? d.dictation.transcribing : d.dictation.start;
  const pill = recording || failed;

  return (
    <div
      className={cn(
        'flex items-center gap-0.5',
        pill && 'rounded-full border bg-background/90 shadow-xs backdrop-blur-sm',
        recording && 'pl-2.5',
      )}
    >
      {recording && (
        <span className='text-xs tabular-nums text-muted-foreground' aria-live='off'>
          {formatElapsed(elapsedMs)}
        </span>
      )}
      {failed && (
        <>
          <Button
            type='button'
            variant='ghost'
            size='icon-sm'
            onClick={onRetry}
            title={d.dictation.retry}
            aria-label={d.dictation.retry}
            className='touch-target rounded-full text-muted-foreground'
          >
            <RotateCcw className='size-4' />
          </Button>
          <Button
            type='button'
            variant='ghost'
            size='icon-sm'
            onClick={onDismiss}
            title={d.dictation.dismiss}
            aria-label={d.dictation.dismiss}
            className='touch-target rounded-full text-muted-foreground'
          >
            <X className='size-4' />
          </Button>
        </>
      )}
      <Button
        type='button'
        variant='ghost'
        size='icon-sm'
        onClick={recording ? onStop : onStart}
        disabled={transcribing || failed}
        title={label}
        aria-label={label}
        aria-pressed={recording}
        className={cn('touch-target rounded-full', recording ? 'text-destructive' : 'text-muted-foreground')}
      >
        {recording ? (
          <Square className='size-4 fill-current' />
        ) : transcribing ? (
          <LoaderIcon className='size-4 animate-spin' />
        ) : (
          <Mic className='size-4' />
        )}
      </Button>
    </div>
  );
}
