// Inserts a dictated transcript into a text field's value at the cursor.
// Pure string logic (no DOM), so it can be tested without a browser.

export interface InsertResult {
  value: string;
  /** Where the cursor goes: right after the inserted text. */
  cursor: number;
  /** True when `text` did not fit `maxLength` and was cut (or dropped). */
  truncated: boolean;
}

const isSpace = (char: string | undefined): boolean => char !== undefined && /\s/.test(char);

/**
 * Replaces the selection with `text`. Puts one space between the text and a
 * neighbouring non-space character on either side (never doubles a space,
 * none at the very start or end of the value). When `maxLength` is given the
 * whole resulting value, spaces included, stays within it (UTF-16 code
 * units, like the browser's `maxLength`); the text is cut to fit.
 */
export function insertDictation(
  value: string,
  selectionStart: number,
  selectionEnd: number,
  text: string,
  maxLength?: number,
): InsertResult {
  const clamp = (n: number) => Math.min(Math.max(n, 0), value.length);
  const a = clamp(selectionStart);
  const b = clamp(selectionEnd);
  const start = Math.min(a, b);
  const end = Math.max(a, b);

  let words = text.trim();
  if (words === '') return { value, cursor: end, truncated: false };

  const before = value.slice(0, start);
  const after = value.slice(end);
  const spaceBefore = before !== '' && !isSpace(before.at(-1));
  const spaceAfter = after !== '' && !isSpace(after[0]);
  const spaces = (spaceBefore ? 1 : 0) + (spaceAfter ? 1 : 0);

  let truncated = false;
  if (maxLength !== undefined) {
    const room = maxLength - before.length - after.length - spaces;
    if (words.length > room) {
      truncated = true;
      words = room > 0 ? words.slice(0, room).trimEnd() : '';
    }
    if (words === '') return { value, cursor: end, truncated: true };
  }

  const head = before + (spaceBefore ? ' ' : '') + words;
  return {
    value: head + (spaceAfter ? ' ' : '') + after,
    cursor: head.length,
    truncated,
  };
}
