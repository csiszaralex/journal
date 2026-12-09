// Shared by EntryForm, which remembers the questions the user regenerated away,
// and the questions route, which tells the model to steer clear of them. Kept
// free of server imports so the form can use it.

/** How many rejected questions one request carries; the oldest drop off first. */
export const MAX_REJECTED_QUESTIONS = 20;
