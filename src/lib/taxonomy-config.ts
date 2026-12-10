// Limits for tags and emotions, shared by the actions that manage them and the
// entry save that attaches them.

/** The longest tag or emotion name (and display name). */
export const TAXONOMY_NAME_MAX_LENGTH = 60;

/** The most tags, and separately the most emotions, one entry can carry. Far
 *  above real use; it only stops a crafted request from creating thousands. */
export const TAXONOMY_ITEMS_PER_ENTRY_MAX = 50;
