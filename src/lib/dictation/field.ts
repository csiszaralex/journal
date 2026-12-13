// What a text field shows and allows while it is being dictated into. Pure
// logic (no DOM), so it can be tested without a browser.

import type { DictationState } from '@/components/journal/dictation/useDictation';
import { insertDictation } from './insert';

export interface PreviewParts {
  /** The value up to the captured selection. */
  before: string;
  /** The preview text with the spaces insertDictation would add around it; '' when there is none. */
  preview: string;
  /** The value after the captured selection. */
  after: string;
}

/**
 * Splits the value around the selection captured when the recording started,
 * so the field can show `before + preview + after` with the preview faint.
 * Uses insertDictation's spacing, so the preview stands where the final text
 * will land. With no preview the value is shown untouched (a selection is
 * only replaced once there is text to replace it with). For display only:
 * the result must never be written into the field's value.
 */
export function splitPreview(value: string, selectionStart: number, selectionEnd: number, preview: string): PreviewParts {
  if (preview.trim() === '') return { before: value, preview: '', after: '' };
  const clamp = (n: number) => Math.min(Math.max(n, 0), value.length);
  const start = Math.min(clamp(selectionStart), clamp(selectionEnd));
  const end = Math.max(clamp(selectionStart), clamp(selectionEnd));
  const before = value.slice(0, start);
  const after = value.slice(end);
  // No maxLength: the preview is shown whole, only the final text is cut to fit.
  const inserted = insertDictation(value, start, end, preview).value;
  return { before, preview: inserted.slice(start, inserted.length - after.length), after };
}

/**
 * Whether the field is read-only: from the tap on the mic (`starting`, before
 * the hook reports `recording`) until the final text is in. A failed post
 * unlocks it; the recording stays kept for retry.
 */
export function isFieldLocked(state: DictationState, starting: boolean): boolean {
  return starting || state === 'recording' || state === 'transcribing';
}
