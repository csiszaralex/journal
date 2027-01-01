'use client';

import { useEffect, useRef } from 'react';
import { LoaderIcon, Mic, RotateCcw, Square, Upload, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useI18n } from '@/i18n/provider';
import { cn } from '@/lib/utils';
import { withShortcut } from '../entry-keys';
import type { DictationState } from './useDictation';
import type { DictationControls } from './useDictationField';

/** Width of one waveform bar, in CSS pixels. */
const BAR_WIDTH = 2;
/** Space between two waveform bars, in CSS pixels. */
const BAR_GAP = 2;
/** Height of a bar at level 0, so silence still shows as a row of dots. */
const BAR_MIN_HEIGHT = 2;
/** Samples kept for the waveform: more than the widest strip shows. */
const MAX_SAMPLES = 1024;

/**
 * Bottom padding that lifts the field's text above the corner controls: one
 * control height (the 28px icon-sm button, 44px under touch-target below sm)
 * plus the controls' bottom-1.5 inset, less the field's 1px border, rounded up.
 */
export const CORNER_PAD = 'pb-9 max-sm:pb-13';
/**
 * Bottom padding that keeps the field's text above the recording strip: the
 * strip's h-16 plus the same inset, less the border, rounded up.
 */
export const STRIP_PAD = 'pb-18';

/**
 * The state that shows the full-width recording strip (waveform, elapsed time,
 * stop) instead of the corner controls. The field positions the controls by
 * this.
 */
export function showsStrip(state: DictationState): boolean {
  return state === 'recording';
}

function formatElapsed(ms: number): string {
  const total = Math.floor(ms / 1000);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

/**
 * The input level as a voice-memo waveform on a canvas: one thin bar per level
 * sample, newest on the right, older ones scrolling left. The samples never go
 * through React state: the canvas listens to the field's level source and
 * redraws in a requestAnimationFrame, at most once per frame. Under
 * prefers-reduced-motion nothing scrolls: a single horizontal bar shows the
 * current level instead.
 */
function Waveform({ subscribe }: { subscribe: DictationControls['subscribeLevel'] }) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    // The bars take the canvas's text colour (a theme variable), read once.
    const color = getComputedStyle(canvas).color;
    const samples: number[] = [];
    let width = 0;
    let height = 0;
    let frame = 0;

    const draw = () => {
      frame = 0;
      const dpr = window.devicePixelRatio || 1;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);
      ctx.fillStyle = color;
      ctx.beginPath();
      if (reduced) {
        const level = samples.at(-1) ?? 0;
        const length = BAR_MIN_HEIGHT + level * (width - BAR_MIN_HEIGHT);
        ctx.roundRect(0, (height - BAR_WIDTH * 2) / 2, length, BAR_WIDTH * 2, BAR_WIDTH);
      } else {
        const count = Math.min(samples.length, Math.floor((width + BAR_GAP) / (BAR_WIDTH + BAR_GAP)));
        for (let i = 0; i < count; i += 1) {
          const level = samples[samples.length - 1 - i];
          const barHeight = BAR_MIN_HEIGHT + level * (height - BAR_MIN_HEIGHT);
          const x = width - BAR_WIDTH - i * (BAR_WIDTH + BAR_GAP);
          ctx.roundRect(x, (height - barHeight) / 2, BAR_WIDTH, barHeight, BAR_WIDTH / 2);
        }
      }
      ctx.fill();
    };
    const schedule = () => {
      if (frame === 0) frame = requestAnimationFrame(draw);
    };

    // The backing store follows the strip's size and the device pixel ratio.
    const resize = () => {
      const dpr = window.devicePixelRatio || 1;
      width = canvas.clientWidth;
      height = canvas.clientHeight;
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      schedule();
    };
    const observer = new ResizeObserver(resize);
    observer.observe(canvas);
    resize();

    const unsubscribe = subscribe((level) => {
      samples.push(level);
      if (samples.length > MAX_SAMPLES) samples.splice(0, samples.length - MAX_SAMPLES);
      schedule();
    });
    return () => {
      unsubscribe();
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [subscribe]);

  return <canvas ref={ref} aria-hidden='true' className='h-full min-w-0 flex-1 text-muted-foreground' />;
}

/**
 * The in-field dictation controls. Idle: the audio upload and the mic, in the
 * field's bottom right corner. Recording: a strip along the whole bottom (h-16, see
 * STRIP_PAD) with the waveform filling it and, in a column at its right end,
 * the elapsed time over the stop button. Transcribing: nothing here; the
 * field shows a spinner over itself. Failed: retry and discard in a pill next
 * to the (disabled) mic, with its own background because it floats over the
 * field's text. Starting (the session check and the microphone prompt): the
 * mic is disabled and spins; after a file pick (its length is read) the upload
 * button spins instead. Only presents useDictationField's controls; the field owns the
 * logic and the preview, and places this (see showsStrip).
 */
export function DictationButton({
  state,
  starting,
  uploading,
  elapsedMs,
  onStart,
  onStop,
  onRetry,
  onDismiss,
  onUpload,
  subscribeLevel,
}: DictationControls) {
  const d = useI18n();
  const fileRef = useRef<HTMLInputElement>(null);
  if (state === 'transcribing') return null;

  if (state === 'recording') {
    return (
      <div className='flex h-16 w-full items-stretch gap-2 pl-1'>
        <Waveform subscribe={subscribeLevel} />
        <div className='flex flex-col items-center justify-end gap-0.5'>
          <span className='text-xs tabular-nums text-muted-foreground' aria-live='off'>
            {formatElapsed(elapsedMs)}
          </span>
          <Button
            type='button'
            tabIndex={-1}
            variant='ghost'
            size='icon-sm'
            onClick={onStop}
            title={withShortcut(d.dictation.stop, 'dictate')}
            aria-label={d.dictation.stop}
            aria-pressed
            className='touch-target rounded-full text-destructive'
          >
            <Square className='size-4 fill-current' />
          </Button>
        </div>
      </div>
    );
  }

  // A kept recording is retried or discarded before a new one can start. Retry
  // and discard stay in the Tab order (start and stop do not): they are the
  // only way out of this state, which blocks saving the form, and no key
  // stands in for them.
  const failed = state === 'failed';
  return (
    <div className={cn('flex items-center gap-0.5', failed && 'rounded-full border bg-background/90 shadow-xs backdrop-blur-sm')}>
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
      {!failed && (
        <>
          <input
            ref={fileRef}
            type='file'
            accept='audio/*'
            tabIndex={-1}
            aria-hidden='true'
            className='hidden'
            onChange={(e) => {
              const file = e.target.files?.[0];
              // Reset, so picking the same file again fires onChange again.
              e.target.value = '';
              if (file) onUpload(file);
            }}
          />
          {/* In the Tab order, unlike the mic: no key stands in for it. */}
          <Button
            type='button'
            variant='ghost'
            size='icon-sm'
            onClick={() => fileRef.current?.click()}
            disabled={starting}
            title={d.dictation.upload}
            aria-label={d.dictation.upload}
            className='touch-target rounded-full text-muted-foreground'
          >
            {uploading ? <LoaderIcon aria-hidden='true' className='size-4 animate-spin' /> : <Upload className='size-4' />}
          </Button>
        </>
      )}
      <Button
        type='button'
        tabIndex={-1}
        variant='ghost'
        size='icon-sm'
        onClick={onStart}
        disabled={failed || starting}
        title={withShortcut(d.dictation.start, 'dictate')}
        aria-label={d.dictation.start}
        aria-pressed={false}
        className='touch-target rounded-full text-muted-foreground'
      >
        {starting && !uploading ? <LoaderIcon aria-hidden='true' className='size-4 animate-spin' /> : <Mic className='size-4' />}
      </Button>
    </div>
  );
}

/**
 * The transcribing state: a spinner centred over the whole field on a faint
 * overlay, so the preview stays dimly visible under it. Announced once as a
 * status with the transcribing label.
 */
export function TranscribingOverlay() {
  const d = useI18n();
  return (
    <div
      role='status'
      className='absolute inset-0 flex items-center justify-center rounded-lg bg-background/60 backdrop-blur-sm'
    >
      <LoaderIcon aria-hidden='true' className='size-5 animate-spin text-muted-foreground' />
      <span className='sr-only'>{d.dictation.transcribing}</span>
    </div>
  );
}
