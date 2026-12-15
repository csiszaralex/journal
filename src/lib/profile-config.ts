// Limits for the self-knowledge profile questions, shared by the AI request
// that generates them (profileQuestionsRequest) and the action that saves them
// (appendProfileQaAction), so a generated question always fits.

/** Longest profile question, in characters. */
export const PROFILE_QUESTION_MAX_LENGTH = 500;

/** Longest answer to one profile question, in characters. */
export const PROFILE_ANSWER_MAX_LENGTH = 2000;

/** Longest free-text bio, in characters. */
export const PROFILE_BIO_MAX_LENGTH = 10000;

/** Longest one of the user's own facts, in characters. */
export const PROFILE_FACT_MAX_LENGTH = 300;

/** How many questions one generation asks the model for. */
export const PROFILE_QUESTIONS_PER_GENERATION = { min: 3, max: 5 } as const;

/**
 * How long the latest profile version keeps absorbing edits, in ms, counted
 * from its last modification. Edits inside it update that version in place
 * (unless an AI call locked it); later ones start a new version.
 */
export const PROFILE_VERSION_WINDOW_MS = 10 * 60_000;
