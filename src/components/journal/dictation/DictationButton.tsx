'use client';

import { LoaderIcon, Mic, RotateCcw, Square, X } from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useRef, type RefObject } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { useI18n } from '@/i18n/provider';
import { insertDictation } from '@/lib/dictation/insert';
import { useDictationAvailability } from './DictationProvider';
import { useDictation } from './useDictation';

export interface DictationButtonProps {
  value: string;
  onChange: (next: string) => void;
  targetRef: RefObject<HTMLTextAreaElement | null>;
  maxLength?: number;
}

function formatElapsed(ms: number): string {
  const total = Math.floor(ms / 1000);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

/**
 * The mic button for one text field, with the elapsed time while recording,
 * a retry button after a failed upload, and the faint preview text below.
 * Renders nothing when the server has no speech-to-text key or the browser
 * cannot record.
 */
export function DictationButton({ value, onChange, targetRef, maxLength }: DictationButtonProps) {
  const d = useI18n();
  const { enabled, preview, correction } = useDictationAvailability();

  // The final text arrives asynchronously: read the value as it is then.
  const valueRef = useRef(value);
  useLayoutEffect(() => {
    valueRef.current = value;
  });
  /**
   * Where the cursor goes once the parent has rendered the inserted text, and
   * the value that insertion produced. Used once: if the next value is a
   * different one (the parent ignored or changed onChange), it is dropped
   * without moving the caret.
   */
  const pendingCursorRef = useRef<{ cursor: number; value: string } | null>(null);

  const placeCursor = useCallback(
    (cursor: number) => {
      const el = targetRef.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(cursor, cursor);
    },
    [targetRef],
  );

  // React writes the new value into the textarea on commit, which moves the
  // cursor to the end, so the cursor is placed after that.
  useEffect(() => {
    const pending = pendingCursorRef.current;
    if (pending === null) return;
    pendingCursorRef.current = null;
    if (pending.value === value) placeCursor(pending.cursor);
  }, [value, placeCursor]);

  const onFinal = useCallback(
    (text: string, corrected: boolean) => {
      const current = valueRef.current;
      const el = targetRef.current;
      const start = el?.selectionStart ?? current.length;
      const end = el?.selectionEnd ?? current.length;
      const result = insertDictation(current, start, end, text, maxLength);
      if (result.truncated) toast(d.dictation.truncated);
      // Only when correction is switched on: with it off every answer is uncorrected.
      if (correction && !corrected) toast(d.dictation.uncorrected);
      if (result.value === current) {
        placeCursor(result.cursor);
        return;
      }
      pendingCursorRef.current = { cursor: result.cursor, value: result.value };
      onChange(result.value);
    },
    [correction, d, maxLength, onChange, placeCursor, targetRef],
  );

  const { state, elapsedMs, previewText, error, start, stop, retry, dismiss, supported } = useDictation({
    preview,
    onFinal,
  });

  useEffect(() => {
    if (error) toast.error(error);
  }, [error]);

  if (!enabled || !supported) return null;

  const recording = state === 'recording';
  const transcribing = state === 'transcribing';
  // A kept recording is retried or discarded before a new one can start.
  const failed = state === 'failed';
  const label = recording ? d.dictation.stop : transcribing ? d.dictation.transcribing : d.dictation.start;

  return (
    <div className='flex w-full flex-col gap-1'>
      <div className='flex items-center justify-end gap-1'>
        <Button
          type='button'
          variant='ghost'
          size='icon-xs'
          onClick={() => (recording ? stop() : void start())}
          disabled={transcribing || failed}
          title={label}
          aria-label={label}
          aria-pressed={recording}
          className={recording ? 'touch-target text-destructive' : 'touch-target text-muted-foreground/60'}
        >
          {recording ? (
            <Square className='size-3 fill-current' />
          ) : transcribing ? (
            <LoaderIcon className='size-3 animate-spin' />
          ) : (
            <Mic className='size-3' />
          )}
        </Button>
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
              size='icon-xs'
              onClick={retry}
              title={d.dictation.retry}
              aria-label={d.dictation.retry}
              className='touch-target text-muted-foreground/60'
            >
              <RotateCcw className='size-3' />
            </Button>
            <Button
              type='button'
              variant='ghost'
              size='icon-xs'
              onClick={dismiss}
              title={d.dictation.dismiss}
              aria-label={d.dictation.dismiss}
              className='touch-target text-muted-foreground/60'
            >
              <X className='size-3' />
            </Button>
          </>
        )}
      </div>
      {previewText && <p className='text-sm text-muted-foreground/60'>{previewText}</p>}
    </div>
  );
}
