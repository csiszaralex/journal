// Limits and kinds for the AI's notes about the user (ai_profile_notes), shared
// by the operation rules (ai-notes.ts), the storage, the writer and the UI.

import type { BooleanSetting } from '@/lib/boolean-setting';

/** Let the AI keep its notes after each recent save. Off, no call is made;
 *  the notes already there stay. */
export const AI_NOTES_ENABLED: BooleanSetting = { key: 'ai_notes_enabled', default: true };

/** The kinds a note can have. */
export const AI_NOTE_KINDS = ['value', 'situation', 'interest', 'asking'] as const;
export type AiNoteKind = (typeof AI_NOTE_KINDS)[number];

/** Most live notes at once, all kinds together. */
export const AI_NOTES_MAX = 30;

/** From this many live notes on, the AI is told to make room before adding. */
export const AI_NOTES_PRESSURE_AT = 25;

/** How many of the user's recently deleted notes the AI is shown, to steer
 *  it away from similar ones. An exact repeat of any deleted note, however
 *  old, is dropped in code (planNoteOps). */
export const AI_NOTES_REJECTED_SHOWN = 5;

/** The writer runs only for a saved entry dated at most this many days before
 *  today's journal day (a summary by its end date), and never for one dated
 *  after it. */
export const AI_NOTES_RECENT_DAYS = 7;

/** Most operations taken from one answer; the rest are dropped. */
export const AI_NOTES_MAX_OPS = 10;

/** Longest note text, in characters. */
export const AI_NOTE_MAX_LENGTH = 200;

/** Longest reason kept on an operation, in characters. A longer one (or an
 *  empty one) is stored as no reason; the operation itself still applies. */
export const AI_NOTE_REASON_MAX_LENGTH = 300;

/**
 * The writer's model call gets this long, with no retry, as the dictation
 * correction does (CORRECTION_TIMEOUT_MS): a stalled call would hold the queue
 * (see `active` in ai-notes-runner.ts), and the next save's run reads the
 * recent entries again, so a run given up on loses little.
 */
export const AI_NOTES_TIMEOUT_MS = 90_000;
