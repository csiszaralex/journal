import type { Dictionary } from '@/i18n/en';
import { ENTRY_SHORTCUTS } from './entry-keys';

/**
 * One line of the "while writing" list. `keys` is pressed together (Ctrl+G),
 * unless `alternatives` is set: then each key works on its own (1–5 or 0).
 */
export type WritingShortcut = { keys: string[]; description: string; alternatives?: boolean };

/**
 * The keys that work inside the entry form, with the labels of the buttons
 * they press. Shared by the `?` dialog (KeyboardShortcuts) and the settings
 * panel (KeyboardShortcutsCollapsible). The question and dictation keys come
 * from ENTRY_SHORTCUTS, so the lists cannot drift from the handlers.
 * Ctrl/⌘+Enter is the form's save, handled in EntryForm's handleFormKeyDown,
 * and the score keys are ScoreRow's (scoreKey), so neither is in that table.
 */
export function writingShortcutList(d: Dictionary): WritingShortcut[] {
  const labels: Record<(typeof ENTRY_SHORTCUTS)[number]['action'], string> = {
    replace: d.entry.questions.replaceQuestion,
    regenerateAll: d.entry.questions.regenerateAll,
    delete: d.common.deleteQuestion,
    edit: d.entry.questions.editQuestion,
    dictate: d.dictation.start,
  };
  return [
    { keys: ['Ctrl/⌘', 'Enter'], description: d.settings.shortcuts.saveEntry },
    ...ENTRY_SHORTCUTS.map((s) => ({ keys: [...s.keys], description: labels[s.action] })),
    { keys: ['1–5', '0'], description: d.settings.shortcuts.scoreKeys, alternatives: true },
  ];
}
