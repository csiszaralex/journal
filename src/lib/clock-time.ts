/**
 * Reads a 24-hour clock time typed by hand. Accepts "H:MM", "HH:MM" and
 * digits only ("HMM", "HHMM"); returns null for anything else, including
 * hours above 23 and minutes above 59.
 */
export function parseClockTime(text: string): { hour: number; minute: number } | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(text.trim()) ?? /^(\d{1,2})(\d{2})$/.exec(text.trim());
  if (!m) return null;
  const hour = Number(m[1]);
  const minute = Number(m[2]);
  if (hour > 23 || minute > 59) return null;
  return { hour, minute };
}

/** Zero-padded "HH:MM", the form `parseClockTime` reads back. */
export function formatClockTime(hour: number, minute: number): string {
  return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
}
