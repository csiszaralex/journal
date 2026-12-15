// Limits on an entry's questions, shared by the form, the questions route and
// POST /api/sync. Kept free of server imports so the form can use it.

/** The longest question and answer an entry stores. */
export const QA_QUESTION_MAX_LENGTH = 500;
export const QA_ANSWER_MAX_LENGTH = 2000;

/** The longest placeholder kept for an answer box. A longer one is dropped, not
 *  cut: a sentence opening cut mid-word reads worse than the default text. */
export const QA_PLACEHOLDER_MAX_LENGTH = 80;

/** Questions the form lets an entry have. */
export const FORM_QUESTIONS_MAX = 6;

/** Questions the server accepts on one entry: above the form's own limit, so it
 *  never refuses what the form produces. */
export const QA_PAIRS_PER_ENTRY_MAX = 10;

/** How many rejected questions one request carries; the oldest drop off first. */
export const MAX_REJECTED_QUESTIONS = 20;
