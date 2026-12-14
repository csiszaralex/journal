/** The slice of a KeyboardEvent the key rules read, so they test without a DOM. */
export type KeyLike = { key: string; ctrlKey: boolean; shiftKey: boolean; altKey: boolean; metaKey: boolean };

export type QuestionAction = 'replace' | 'regenerateAll' | 'delete' | 'edit';

/**
 * The one place the entry shortcuts are defined: the handlers and the button
 * tooltips both read this table, so a key cannot differ between them. The last
 * key of each entry is the letter, the ones before it are modifiers.
 */
export const ENTRY_SHORTCUTS: readonly { action: QuestionAction | 'dictate'; keys: readonly string[] }[] = [
  { action: 'replace', keys: ['Ctrl', 'G'] },
  { action: 'regenerateAll', keys: ['Ctrl', 'Shift', 'G'] },
  { action: 'delete', keys: ['Ctrl', 'D'] },
  { action: 'edit', keys: ['Ctrl', 'E'] },
  { action: 'dictate', keys: ['Ctrl', 'M'] },
];

/** True when the event is exactly Ctrl (+ Shift if listed) and the table's letter. */
function matches(e: KeyLike, keys: readonly string[]): boolean {
  const letter = keys[keys.length - 1].toLowerCase();
  return (
    e.ctrlKey &&
    // Ctrl+Alt is how AltGr reports on Windows keyboards: it types characters, not shortcuts.
    !e.altKey &&
    !e.metaKey &&
    e.shiftKey === keys.includes('Shift') &&
    e.key.toLowerCase() === letter
  );
}

export function questionShortcut(e: KeyLike): QuestionAction | null {
  for (const s of ENTRY_SHORTCUTS) {
    if (s.action !== 'dictate' && matches(e, s.keys)) return s.action;
  }
  return null;
}

export function isDictationShortcut(e: KeyLike): boolean {
  return ENTRY_SHORTCUTS.some((s) => s.action === 'dictate' && matches(e, s.keys));
}

export function shortcutLabel(action: QuestionAction | 'dictate'): string {
  const entry = ENTRY_SHORTCUTS.find((s) => s.action === action);
  return entry ? entry.keys.join('+') : '';
}

export function withShortcut(label: string, action: QuestionAction | 'dictate'): string {
  return `${label} (${shortcutLabel(action)})`;
}

/**
 * A score row's key: 1–5 sets that score, 0/Backspace/Delete clears it. A held
 * Ctrl/Alt/Meta is left to the browser (Ctrl+1 switches the tab).
 */
export function scoreKey(e: KeyLike): number | 'clear' | null {
  if (e.ctrlKey || e.altKey || e.metaKey) return null;
  if (e.key >= '1' && e.key <= '5' && e.key.length === 1) return Number(e.key);
  if (e.key === '0' || e.key === 'Backspace' || e.key === 'Delete') return 'clear';
  return null;
}

/**
 * Whether focus may be moved to a block's new target: only when nothing else
 * holds it (null or the body, as after the focused button was removed) or it
 * is still inside the block. Focus the user moved elsewhere stays. Structural
 * types so it tests without a DOM; callers pass
 * `document.activeElement, rootRef.current, document.body`.
 */
export function shouldRestoreFocus(
  active: unknown,
  block: { contains(node: unknown): boolean } | null,
  body: unknown,
): boolean {
  return active === null || active === body || (block !== null && block.contains(active));
}

/** Where focus goes after deleting the answer at `index`, `remaining` answers left. */
export function focusAfterDelete(index: number, remaining: number): { answer: number } | 'ask' {
  if (index < remaining) return { answer: index };
  if (remaining > 0) return { answer: index - 1 };
  return 'ask';
}
