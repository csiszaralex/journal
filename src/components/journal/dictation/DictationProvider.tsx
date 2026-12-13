'use client';

import { createContext, useContext } from 'react';

export interface DictationAvailability {
  /** The server has a speech-to-text key. Only this boolean crosses to the browser, never the key. */
  enabled: boolean;
  /** Show the raw transcript of each chunk while dictating. */
  preview: boolean;
  /** The final transcript is sent for correction, so an uncorrected answer is worth a notice. */
  correction: boolean;
}

const DictationContext = createContext<DictationAvailability>({
  enabled: false,
  preview: false,
  correction: false,
});

export function DictationProvider({
  enabled,
  preview,
  correction,
  children,
}: DictationAvailability & { children: React.ReactNode }) {
  return <DictationContext.Provider value={{ enabled, preview, correction }}>{children}</DictationContext.Provider>;
}

/** Outside a provider dictation is off, so a button rendered there shows nothing. */
export function useDictationAvailability(): DictationAvailability {
  return useContext(DictationContext);
}
