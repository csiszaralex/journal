'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { PreviewMode } from '@/lib/dictation/config';

export interface DictationAvailability {
  /** The server has a speech-to-text key. Only this boolean crosses to the browser, never the key. */
  enabled: boolean;
  /** Where the raw transcript of each chunk is shown while dictating (see previewOn). */
  preview: PreviewMode;
  /** The final transcript is sent for correction, so an uncorrected answer is worth a notice. */
  correction: boolean;
}

const DictationContext = createContext<DictationAvailability>({
  enabled: false,
  preview: 'never',
  correction: false,
});

interface DictationBusy {
  /** Some field on the page is dictating (see isFieldBusy). */
  busy: boolean;
  /** Counts the caller as busy until the returned function is called. */
  report(): () => void;
}

const DictationBusyContext = createContext<DictationBusy>({ busy: false, report: () => () => {} });

export function DictationProvider({
  enabled,
  preview,
  correction,
  children,
}: DictationAvailability & { children: React.ReactNode }) {
  const availability = useMemo(() => ({ enabled, preview, correction }), [enabled, preview, correction]);

  const [count, setCount] = useState(0);
  const report = useCallback(() => {
    setCount((n) => n + 1);
    let done = false;
    return () => {
      if (done) return;
      done = true;
      setCount((n) => n - 1);
    };
  }, []);
  const busy = useMemo(() => ({ busy: count > 0, report }), [count, report]);

  return (
    <DictationContext.Provider value={availability}>
      <DictationBusyContext.Provider value={busy}>{children}</DictationBusyContext.Provider>
    </DictationContext.Provider>
  );
}

/** Outside a provider dictation is off, so a DictationTextarea rendered there is a plain textarea. */
export function useDictationAvailability(): DictationAvailability {
  return useContext(DictationContext);
}

/**
 * Whether a field on the page is dictating. Whatever would unmount a field or
 * replace its value (saving, navigating, a template) waits while it is true:
 * a dictation whose field goes away is lost without a word.
 */
export function useDictationBusy(): boolean {
  return useContext(DictationBusyContext).busy;
}

/** Counts the calling field as busy while `busy` is true and it is mounted. */
export function useReportDictationBusy(busy: boolean): void {
  const { report } = useContext(DictationBusyContext);
  useEffect(() => {
    if (!busy) return;
    return report();
  }, [busy, report]);
}

const RecordingDayContext = createContext<string | null>(null);

/** The journal day (yyyy-MM-dd) a recording dictated inside is kept under: the form's day. */
export function RecordingDayProvider({ day, children }: { day: string; children: React.ReactNode }) {
  return <RecordingDayContext.Provider value={day}>{children}</RecordingDayContext.Provider>;
}

/** The day set by the nearest RecordingDayProvider, or null outside one. */
export function useRecordingDay(): string | null {
  return useContext(RecordingDayContext);
}
