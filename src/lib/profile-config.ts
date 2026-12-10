// Limits for the self-knowledge profile questions, shared by the AI route that
// generates them (src/app/api/ai/profile-questions/route.ts) and the action
// that saves them (appendProfileQaAction), so a generated question always fits.

/** Longest profile question, in characters. */
export const PROFILE_QUESTION_MAX_LENGTH = 500;

/** Longest answer to one profile question, in characters. */
export const PROFILE_ANSWER_MAX_LENGTH = 2000;

/** Longest free-text bio, in characters. */
export const PROFILE_BIO_MAX_LENGTH = 10000;

/** How many questions one generation asks the model for. */
export const PROFILE_QUESTIONS_PER_GENERATION = { min: 3, max: 5 } as const;
