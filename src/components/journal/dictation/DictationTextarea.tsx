'use client';

import { useCallback, useLayoutEffect, useRef, type ComponentProps } from 'react';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';
import { DictationButton } from './DictationButton';
import { useDictationField } from './useDictationField';

export type DictationTextareaProps = Omit<ComponentProps<'textarea'>, 'value' | 'onChange'> & {
  value: string;
  onChange: (next: string) => void;
  /** Also the limit the dictated text is cut to. */
  maxLength?: number;
};

/**
 * A drop-in for the shadcn Textarea with the dictation controls floating in
 * its bottom right corner, over a right-hand column the text never runs
 * into. While dictating the field is read-only and shows the
 * preview faintly where the text will land; the preview never reaches
 * `onChange`. Without dictation (no server key, or the browser cannot
 * record) it is the plain Textarea.
 */
export function DictationTextarea({ value, onChange, maxLength, className, ref, onScroll, ...props }: DictationTextareaProps) {
  const innerRef = useRef<HTMLTextAreaElement>(null);
  const mirrorRef = useRef<HTMLDivElement>(null);
  const field = useDictationField({ value, onChange, targetRef: innerRef, maxLength });
  const { display, locked } = field;
  // While locked the textarea holds the preview too (in transparent text), so
  // its height and scrolling follow what is shown; onChange cannot fire on a
  // read-only field, so the preview never reaches the value.
  const shown = display ? display.before + display.preview + display.after : value;
  const mirrored = display !== null;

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

  if (!field.available) {
    return (
      <Textarea
        ref={ref}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        maxLength={maxLength}
        className={className}
        onScroll={onScroll}
        {...props}
      />
    );
  }

  return (
    <div className='relative w-full'>
      <Textarea
        {...props}
        ref={setRef}
        value={shown}
        onChange={(e) => onChange(e.target.value)}
        onScroll={(e) => {
          syncMirror();
          onScroll?.(e);
        }}
        maxLength={maxLength}
        readOnly={locked || props.readOnly}
        aria-busy={locked || undefined}
        className={cn(
          className,
          // The right-hand column the mic floats in (wider below sm, where
          // touch-target makes it 44px); the mirror reserves the same.
          'pr-10 max-sm:pr-13',
          display && 'text-transparent caret-transparent',
        )}
      />
      {display && (
        <div
          ref={mirrorRef}
          aria-hidden
          className={cn(
            // The textarea's text box: Textarea's padding and font size, the
            // caller's typography, the controls' column, the browser's
            // textarea wrapping. Inset by the textarea's 1px border.
            'px-2.5 py-2 text-base md:text-sm',
            className,
            'pr-10 max-sm:pr-13',
            'pointer-events-none absolute top-px left-px min-h-0 overflow-hidden border-0 bg-transparent wrap-break-word whitespace-pre-wrap',
          )}
        >
          {display.before}
          <span className='text-muted-foreground/60'>{display.preview}</span>
          {display.after}
        </div>
      )}
      <span className='sr-only' aria-live='polite'>
        {locked ? field.previewText : ''}
      </span>
      <div className='absolute right-1.5 bottom-1.5'>
        <DictationButton {...field.controls} />
      </div>
    </div>
  );
}
