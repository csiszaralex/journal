/**
 * Words that appear in more than one place. Everything here was a literal
 * repeated across at least two files before extraction — "Cancel" in five
 * dialogs, a delete button in seven — so a single key keeps them from drifting
 * apart the way `Mégse` and `Mégsem` already had.
 */
export const common = {
  cancel: 'Cancel',
  save: 'Save',
  saving: 'Saving…',
  delete: 'Delete',
  deleting: 'Deleting…',
  edit: 'Edit',
  close: 'Close',
  /** Emptying a form, not deleting a record — a different word in some languages. */
  clear: 'Clear',
  generate: 'Generate',
  generating: 'Generating…',
  loading: 'Loading…',
  saved: 'Saved',
  /** The action on a toast that takes back what was just done (ticking an
   *  intention, removing a tag or emotion from an entry). */
  undo: 'Undo',
  /** The version marker beside an entry — on its card, in the form's header,
   *  and on both history screens. Shared so the four cannot drift apart. */
  versionLabel: (n: number) => `v${n}`,
  /** The empty journal textarea, in the entry form and in the template editor —
   *  the same invitation, so the same words. */
  entryTextPlaceholder: 'Write freely…',
  /** The ends of a 1 to 5 score row (mood, energy), as the accessible name and
   *  tooltip of its first and last button: the colours alone do not say which
   *  end is which. */
  scoreLow: (score: number) => `${score} (low)`,
  scoreHigh: (score: number) => `${score} (high)`,

  /**
   * Removing an AI-written question, which happens in two places: the questions
   * block inside the entry form, and the profile's list of known facts. It is
   * one dialog over two different lists, so it is written once.
   */
  deleteQuestion: 'Delete question',
  deleteQuestionTitle: 'Delete this question?',
  deleteQuestionDescription: 'The answer you typed will be lost.',
  previous: '← Previous',
  next: 'Next →',
  page: (n: number) => `Page ${n}`,
  noResults: 'No results.',
  /** Back-link to the settings index, shown at the top of every subpage. */
  backToSettings: 'Settings',
  networkError: 'Network error. Please try again.',
  unexpectedError: 'Something went wrong. Please try again.',
  /** The app's error page (src/app/(app)/error.tsx). */
  errorPageTitle: 'This page could not be loaded',
  errorPageBody: 'Check your connection, then try again. Whatever you saved is safe.',
  retry: 'Try again',
};

export type Common = typeof common;
