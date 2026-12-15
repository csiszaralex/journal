// Limits and kinds for the AI's notes about the user (ai_profile_notes), shared
// by the operation rules (ai-notes.ts), the storage and the UI.

/** The kinds a note can have. */
export const AI_NOTE_KINDS = ['value', 'situation', 'interest', 'asking'] as const;
export type AiNoteKind = (typeof AI_NOTE_KINDS)[number];

/** Most live notes at once, all kinds together. */
export const AI_NOTES_MAX = 30;

/** From this many live notes on, the AI is told to make room before adding. */
export const AI_NOTES_PRESSURE_AT = 25;

/** How many of the user's recently deleted notes the AI is shown. */
export const AI_NOTES_REJECTED_SHOWN = 5;

/** How many days back a note counts as recent. */
export const AI_NOTES_RECENT_DAYS = 7;

/** Longest note text, in characters. */
export const AI_NOTE_MAX_LENGTH = 200;
