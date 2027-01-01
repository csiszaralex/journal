'use client';

// Everything a dictated text field needs that does not depend on the field's
// element type: the selection captured at the tap, the lock, the preview
// split and the final insertion with the caret placed after it.
// DictationTextarea is a shell over it; a single-line input could be another.

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { toast } from 'sonner';
import { useCoarsePointer } from '@/hooks/use-coarse-pointer';
import { useI18n } from '@/i18n/provider';
import { journalToday } from '@/lib/date';
import { previewOn } from '@/lib/dictation/config';
import { captureAt, isFieldBusy, isFieldLocked, splitPreview, type FieldSelection, type PreviewParts } from '@/lib/dictation/field';
import { recordingFieldLabel } from '@/lib/dictation/final-post';
import { insertDictation } from '@/lib/dictation/insert';
import { useDictationAvailability, useRecordingDay, useReportDictationBusy } from './DictationProvider';
import { useDictation, type DictationState } from './useDictation';

type TextField = HTMLTextAreaElement | HTMLInputElement;

export interface UseDictationFieldOptions {
  value: string;
  onChange: (next: string) => void;
  targetRef: RefObject<TextField | null>;
  maxLength?: number;
  /** The field the kept recording is filed under: 'text' for the main field, the question for an answer. */
  recordingField: string;
}

export interface DictationControls {
  state: DictationState;
  /**
   * Between the tap on the mic and the recording (session check, microphone
   * prompt), or between picking a file and its post (reading its length).
   */
  starting: boolean;
  /** `starting` because of a picked file, not the mic. */
  uploading: boolean;
  elapsedMs: number;
  onStart(): void;
  onStop(): void;
  onRetry(): void;
  onDismiss(): void;
  /** Transcribes a picked audio file into the field, like a dictation. */
  onUpload(file: File): void;
  /**
   * Listens to the smoothed input level (0..1, about every 50 ms while
   * recording, then a final 0). Outside React state so a level update does not
   * re-render the field; returns the unsubscribe function.
   */
  subscribeLevel(listener: (level: number) => void): () => void;
}

export interface UseDictationField {
  /** The server has a key and the browser can record; otherwise the field is a plain one. */
  available: boolean;
  /** Read-only from the tap on the mic (or the file pick) until the final text is in (or the post fails). */
  locked: boolean;
  /** What the field shows while locked; null when it shows its plain value. */
  display: PreviewParts | null;
  /** The raw preview text, for a polite screen reader announcement. */
  previewText: string;
  controls: DictationControls;
  /** For the field's onFocus: from then on its selection is where dictated text goes (see captureAt). */
  onFocus(): void;
}

export function useDictationField({
  value,
  onChange,
  targetRef,
  maxLength,
  recordingField,
}: UseDictationFieldOptions): UseDictationField {
  const d = useI18n();
  const { enabled, preview, correction } = useDictationAvailability();
  const coarsePointer = useCoarsePointer();
  // Outside a RecordingDayProvider the recording belongs to today's journal day.
  const journalDate = useRecordingDay() ?? journalToday();
  const recording = useMemo(
    () => ({ journalDate, field: recordingFieldLabel(recordingField) }),
    [journalDate, recordingField],
  );

  // The final text arrives asynchronously: read the value as it is then.
  const valueRef = useRef(value);
  useLayoutEffect(() => {
    valueRef.current = value;
  });

  /**
   * The selection when the mic (or retry) was tapped or a file was picked. The field is read-only
   * from then on, but a read-only field still lets the caret be moved by a
   * click, so the live selection is not where the text goes.
   */
  const [selection, setSelection] = useState<FieldSelection | null>(null);
  /** Whether the field has been focused in this mount (see captureAt). */
  const touchedRef = useRef(false);
  const onFocus = useCallback(() => {
    touchedRef.current = true;
  }, []);
  const captureSelection = useCallback(() => {
    const el = targetRef.current;
    const current = valueRef.current;
    const live = el ? { start: el.selectionStart ?? current.length, end: el.selectionEnd ?? current.length } : null;
    setSelection(captureAt(live, touchedRef.current, current.length));
  }, [targetRef]);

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

  // React writes the new value into the field on commit, which moves the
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
      const at = selection ?? { start: current.length, end: current.length };
      const result = insertDictation(current, at.start, at.end, text, maxLength);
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
    [correction, d, maxLength, onChange, placeCursor, selection],
  );

  const levelListeners = useRef(new Set<(level: number) => void>());
  const subscribeLevel = useCallback((listener: (level: number) => void) => {
    const listeners = levelListeners.current;
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }, []);
  const onLevel = useCallback((level: number) => {
    for (const listener of levelListeners.current) listener(level);
  }, []);

  const { state, elapsedMs, previewText, error, start, stop, retry, dismiss, upload, supported } = useDictation({
    preview: previewOn(preview, coarsePointer),
    onFinal,
    onLevel,
    recording,
  });

  useEffect(() => {
    if (error) toast.error(error);
  }, [error]);

  // Locks the field between the tap and the hook reporting `recording`
  // (the session check and the microphone prompt come first).
  const [starting, setStarting] = useState(false);

  const onStart = useCallback(() => {
    captureSelection();
    setStarting(true);
    // start() resolves once recording runs or has been abandoned (idle again).
    void start().finally(() => setStarting(false));
  }, [captureSelection, start]);

  const [uploading, setUploading] = useState(false);

  const onUpload = useCallback(
    (file: File) => {
      captureSelection();
      setStarting(true);
      setUploading(true);
      // upload() resolves once the post runs (transcribing) or the file was refused.
      void upload(file)
        .then((refusal) => {
          // Shown where the dictation errors are (the error toast above).
          if (refusal) toast.error(refusal);
        })
        .finally(() => {
          setStarting(false);
          setUploading(false);
        });
    },
    [captureSelection, upload],
  );

  const onRetry = useCallback(() => {
    // The field was editable while the post had failed: the text goes where the caret is now.
    captureSelection();
    retry();
  }, [captureSelection, retry]);

  const locked = isFieldLocked(state, starting);
  useReportDictationBusy(isFieldBusy(state, starting));
  const display =
    locked && selection ? splitPreview(value, selection.start, selection.end, previewText) : null;

  return {
    available: enabled && supported,
    locked,
    display,
    previewText,
    controls: {
      state,
      starting,
      uploading,
      elapsedMs,
      onStart,
      onStop: stop,
      onRetry,
      onDismiss: dismiss,
      onUpload,
      subscribeLevel,
    },
    onFocus,
  };
}
