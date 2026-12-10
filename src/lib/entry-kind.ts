/** What an entry is: one day's writing, or a summary covering a run of days. */
export const ENTRY_KINDS = ['daily', 'summary'] as const;

export type EntryKind = (typeof ENTRY_KINDS)[number];
