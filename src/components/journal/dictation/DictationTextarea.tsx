'use client';

import { useCallback, useLayoutEffect, useRef, useState, type ComponentProps } from 'react';
import { Textarea } from '@/components/ui/textarea';
import { boxHeight, lastLineBottom, runsUnderControls, type CornerBox } from '@/lib/dictation/corner';
import { cn } from '@/lib/utils';
import { isDictationShortcut } from '../entry-keys';
import { CORNER_PAD, DictationButton, showsStrip, STRIP_PAD, TranscribingOverlay } from './DictationButton';
import { useDictationField } from './useDictationField';

export type DictationTextareaProps = Omit<ComponentProps<'textarea'>, 'value' | 'onChange'> & {
  value: string;
  onChange: (next: string) => void;
  /** Also the limit the dictated text is cut to. */
  maxLength?: number;
  /** The field a kept recording is filed under: 'text' for the main field, the question for an answer. */
  recordingField: string;
};

/** Textarea's own text box: its padding and font size. The mirror and the measurer copy it. */
const TEXT_BOX = 'px-2.5 py-2 text-base md:text-sm';
/** Space kept between the end of the text and the corner controls, in CSS pixels. */
const CORNER_GAP = 4;

const px = (value: string) => parseFloat(value) || 0;

/**
 * A drop-in for the shadcn Textarea with the dictation controls floating in
 * its bottom right corner. The text uses the full width; only when its last
 * line would run under the controls does the field get bottom padding that
 * lifts the text above them. While recording a strip with the waveform takes
 * the bottom (see DictationButton); while transcribing a spinner covers the
 * field. While dictating the field is read-only and shows the preview faintly
 * where the text will land; the preview never reaches `onChange`. Without dictation (no server key, or
 * the browser cannot record) it is the plain Textarea, in the same wrapper.
 */
export function DictationTextarea({
  value,
  onChange,
  maxLength,
  recordingField,
  className,
  ref,
  onScroll,
  onFocus,
  onKeyDown,
  ...props
}: DictationTextareaProps) {
  const innerRef = useRef<HTMLTextAreaElement>(null);
  const mirrorRef = useRef<HTMLDivElement>(null);
  const measureRef = useRef<HTMLDivElement>(null);
  const markerRef = useRef<HTMLSpanElement>(null);
  const controlsRef = useRef<HTMLDivElement>(null);
  const field = useDictationField({ value, onChange, targetRef: innerRef, maxLength, recordingField });
  const { display, locked } = field;
  const strip = showsStrip(field.controls.state);
  const [cornerPad, setCornerPad] = useState(false);
  // While locked the textarea holds the preview too (in transparent text), so
  // its height and scrolling follow what is shown; the field is read-only and
  // onChange is ignored meanwhile, so the preview never reaches the value.
  const shown = display ? display.before + display.preview + display.after : value;
  const mirrored = display !== null;
  // Locked covers the strip, the moment before it appears and transcribing
  // after it, so the text does not jump as the states change.
  const bottomPad = locked ? STRIP_PAD : cornerPad ? CORNER_PAD : undefined;
  // An empty field shows its placeholder, which can run under the mic too.
  const measured = value || (typeof props.placeholder === 'string' ? props.placeholder : '');

  const setRef = useCallback(
    (el: HTMLTextAreaElement | null) => {
      innerRef.current = el;
      if (typeof ref === 'function') return ref(el);
      if (ref) (ref as { current: HTMLTextAreaElement | null }).current = el;
    },
    [ref],
  );

  // The mirror covers exactly the textarea's text area (its client box, so a
  // scrollbar does not change the wrapping) at the same scroll position.
  const syncMirror = useCallback(() => {
    const el = innerRef.current;
    const mirror = mirrorRef.current;
    if (!el || !mirror) return;
    mirror.style.width = `${el.clientWidth}px`;
    mirror.style.height = `${el.clientHeight}px`;
    mirror.scrollTop = el.scrollTop;
  }, []);

  useLayoutEffect(() => {
    if (!mirrored) return;
    syncMirror();
    const el = innerRef.current;
    if (!el) return;
    const observer = new ResizeObserver(syncMirror);
    observer.observe(el);
    return () => observer.disconnect();
  }, [mirrored, shown, syncMirror]);

  // Decides cornerPad from the layout the textarea would have without it, so
  // the padding never undoes its own reason. The measurer is the text box at
  // the textarea's client width and its natural height, clipped out of sight:
  // its height less the bottom padding is where the text ends, the marker
  // after the text is where the last line ends.
  const measureCorner = useCallback(() => {
    const el = innerRef.current;
    const measure = measureRef.current;
    const marker = markerRef.current;
    const controls = controlsRef.current;
    if (!el || !measure || !marker || !controls) return;
    measure.style.width = `${el.clientWidth}px`;
    const style = getComputedStyle(el);
    const paddingBottom = px(getComputedStyle(measure).paddingBottom);
    const borderY = px(style.borderTopWidth) + px(style.borderBottomWidth);
    const borderBox = style.boxSizing === 'border-box';
    const toPaddingBox = (length: number) => (borderBox ? length - borderY : length + px(style.paddingTop) + px(style.paddingBottom));
    const box: CornerBox = {
      textBottom: measure.offsetHeight - paddingBottom,
      paddingBottom,
      minHeight: Math.max(0, toPaddingBox(px(style.minHeight))),
      maxHeight: style.maxHeight === 'none' ? Infinity : toPaddingBox(px(style.maxHeight)),
      // An inline height comes from the resize handle; the classes size to the content.
      fixedHeight: el.style.height ? el.clientHeight : null,
    };
    // The controls hang from the box's bottom, so their top follows the unpadded height.
    const controlsFromBottom = el.offsetHeight - controls.offsetTop;
    setCornerPad(
      runsUnderControls({
        lineEnd: marker.offsetLeft,
        lineBottom: lastLineBottom(box),
        controlsLeft: controls.offsetLeft - el.clientLeft,
        controlsTop: boxHeight(box) + px(style.borderBottomWidth) - controlsFromBottom,
        gap: CORNER_GAP,
      }),
    );
  }, []);

  useLayoutEffect(() => {
    if (!field.available) return;
    measureCorner();
    const observer = new ResizeObserver(measureCorner);
    for (const el of [innerRef.current, controlsRef.current, measureRef.current]) if (el) observer.observe(el);
    return () => observer.disconnect();
  }, [field.available, measured, field.controls.state, measureCorner]);

  // One tree whether dictation is available or not: availability is only
  // known after hydration, and a different wrapper would remount the textarea
  // then, losing its focus and anything typed before.
  return (
    <div className='relative w-full'>
      <Textarea
        {...props}
        ref={setRef}
        value={shown}
        // The value never changes while locked, whatever the browser does with
        // a read-only field (an IME composition in flight at the tap, say).
        onChange={(e) => {
          if (!locked) onChange(e.target.value);
        }}
        onScroll={(e) => {
          syncMirror();
          onScroll?.(e);
        }}
        onFocus={(e) => {
          field.onFocus();
          onFocus?.(e);
        }}
        onKeyDown={(e) => {
          // The caller's keys first: one that handled the event owns it.
          onKeyDown?.(e);
          if (e.defaultPrevented || !field.available || !isDictationShortcut(e)) return;
          // Always consumed on a match, so Ctrl+M never reaches the browser while a
          // state (transcribing, a kept recording) has nothing to start or stop.
          // A held key acts once: an auto-repeat landing after the start would
          // stop the recording it just began.
          e.preventDefault();
          if (e.repeat) return;
          const { state, starting, onStart, onStop } = field.controls;
          if (state === 'idle' && !starting) onStart();
          else if (state === 'recording') onStop();
        }}
        maxLength={maxLength}
        readOnly={locked || props.readOnly}
        aria-busy={locked || undefined}
        className={cn(className, field.available && bottomPad, display && 'text-transparent caret-transparent')}
      />
      {field.available && (
        <>
          {display && (
            <div
              ref={mirrorRef}
              aria-hidden
              className={cn(
                // The textarea's text box: its padding and font size, the
                // caller's typography, the strip's bottom padding, the browser's
                // textarea wrapping. Inset by the textarea's 1px border.
                TEXT_BOX,
                className,
                STRIP_PAD,
                'pointer-events-none absolute top-px left-px min-h-0 overflow-hidden border-0 bg-transparent wrap-break-word whitespace-pre-wrap',
              )}
            >
              {display.before}
              <span className='text-muted-foreground/60'>{display.preview}</span>
              {display.after}
            </div>
          )}
          <div aria-hidden className='pointer-events-none invisible absolute top-0 left-0 size-0 overflow-hidden'>
            <div
              ref={measureRef}
              className={cn(
                // As the mirror, without the extra padding, at its natural height (see measureCorner).
                TEXT_BOX,
                className,
                'relative h-auto min-h-0 max-h-none resize-none overflow-visible border-0 wrap-break-word whitespace-pre-wrap',
              )}
            >
              {measured}
              <span ref={markerRef}>{'\u200b'}</span>
            </div>
          </div>
          <span className='sr-only' aria-live='polite'>
            {locked ? field.previewText : ''}
          </span>
          <div ref={controlsRef} className={cn('absolute right-1.5 bottom-1.5', strip && 'left-1.5')}>
            <DictationButton {...field.controls} />
          </div>
          {field.controls.state === 'transcribing' && <TranscribingOverlay />}
        </>
      )}
    </div>
  );
}
