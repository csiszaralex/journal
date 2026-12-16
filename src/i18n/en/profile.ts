/**
 * The "About me" settings page: the free-text bio the AI is given as context,
 * and the list of profile questions it asks alongside it.
 *
 * Words shared with the rest of the app — the saving and saved status, the generating
 * state of the button, the network and unexpected errors, and the cancel and
 * delete buttons in the dialog — are NOT here. They live in `common`.
 */
export const profile = {
  /** The page heading. Separate from `settings.cards.profile`, the label on the
   *  card that opens it: the card names a section, this addresses the reader. */
  title: 'About me',

  /** The line under the heading, saying what any of this is for. */
  intro:
    'Write down whatever helps the journal ask you questions that fit — your work, your family, your hobbies, the habits you keep.',

  /** The free-text half. */
  bio: {
    heading: 'Free description',
    /** An example, not a rule. Each language writes one that sounds like
     *  someone from that language talking about themselves. */
    placeholder: 'E.g. I run a restaurant, I have two children, I go running regularly…',
  },

  /** The generated questions and the answers typed under them. */
  qa: {
    heading: 'Questions and answers',
    /** Shorter than `entry.questions.answerPlaceholder` on purpose: these
     *  answers are notes about a life, not a reflection on a day. */
    answerPlaceholder: 'Answer briefly…',
    /** Asks the AI for more questions. Its busy state is `common.generating`;
     *  only the idle label is here, because it names what is generated. */
    generate: 'Generate questions',

    // Removing a question is `common.deleteQuestion*` — the same dialog the
    // entry form shows over its own questions, so it is written once.
  },

  /** The user's own short facts, listed under the questions. */
  facts: {
    heading: 'My facts',
    placeholder: 'A short fact about you, e.g. I have two children',
    add: 'Add',
    /** Aria label of the delete button on one fact. */
    delete: 'Delete fact',
    /** Shown when a fact is saved with nothing but spaces in it. */
    empty: 'A fact cannot be empty.',
    deleteTitle: 'Delete this fact?',
    deleteDescription: 'The fact will be lost.',
  },

  /** The AI's notes about the user. `kinds` names each note kind; it is the one
   *  place for these words (the profile page and the AI log both use it). */
  aiNotes: {
    kinds: { value: 'Value', situation: 'Situation', interest: 'Interest', asking: 'Asking tip' },
    heading: 'Notes the AI keeps',
    /** Under the heading: what these are and what the user can do with them. */
    intro:
      'What the AI has noticed about you while reading your entries. It uses these notes when it asks you questions. Move one to your own facts to keep it as yours, or delete it: the AI cannot write the same note again and is asked to avoid similar ones.',
    /** Shown when the AI has no notes yet and the switch is on. */
    empty: 'The AI writes its notes here after you save entries.',
    /** Shown when the switch in Settings is off: the notes stay and are still used. */
    offHint: 'The AI is not writing new notes right now. The ones below are kept and still used.',
    /** The link in that hint. */
    offHintLink: 'Settings',
    createdAt: (when: string): string => `Written: ${when}`,
    modifiedAt: (when: string): string => `Last changed: ${when}`,
    moveToFacts: 'Move to my facts',
    delete: 'Delete note',
    /** The text of the expander that shows a note's history. */
    history: (n: number): string => `History (${n})`,
    /** The expander under the live notes that shows the deleted and moved
     *  ones, read-only. */
    earlier: (n: number): string => `Earlier notes (${n})`,
    earlierIntro: 'Notes deleted by you or the AI, or moved to your facts, with their history.',
    /** What each event in the history did. */
    ops: { add: 'Added', update: 'Changed', delete: 'Removed by the AI', user_delete: 'Deleted by you', move: 'Moved to your facts' },
    reason: (text: string): string => `Reason: ${text}`,
    /** The link to the entry an event came from, e.g. "from the entry of Dec 1, 2026". */
    fromEntry: (date: string): string => `From the entry of ${date}`,
    /** In place of that link when the entry was deleted. */
    deletedEntry: (date: string): string => `From an entry of ${date} (deleted)`,
    deleteTitle: 'Delete this note?',
    deleteDescription: 'The AI will not use it any more. It cannot write the same note again and is asked to avoid similar ones.',
    /** An asking tip is a question tip, not a statement about the user, so it cannot become a fact. */
    cannotMove: 'An asking tip cannot be moved to your facts.',
    /** The note was already deleted since the page was drawn. */
    gone: 'This note is no longer there. Reload the page.',
  },

  /** The link on the profile page into the read-only history. */
  historyLink: 'Version history',

  /** The read-only history page. The version marker is `common.versionLabel`
   *  and the "Current" badge is `history.version.currentBadge`. */
  history: {
    title: 'Profile history',
    /** Back-link to the profile page, not to the settings index. */
    backToProfile: 'Back to profile',
    /** Under the title. Each language writes the whole phrase (inflection). */
    versionCount: (n: number) => `${n} ${n === 1 ? 'version' : 'versions'}`,
    /** When the version was first written. */
    startedAt: (when: string) => `Started ${when}`,
    /** When the version was last changed. */
    modifiedAt: (when: string) => `Last modified ${when}`,
    /** Marks a version an AI call has used; it is frozen from then on. */
    sentToAi: 'Sent to AI',
    /** The label over a version's questions and answers; `qa.heading` plus the count. */
    qaCount: (n: number) => `Questions and answers (${n})`,
    /** Shown in place of an answer the version has none for. */
    unanswered: 'Unanswered',
    /** The label over a version's own facts; `facts.heading` plus the count. */
    factCount: (n: number) => `My facts (${n})`,
    empty: 'No profile versions yet.',
  },
};

export type Profile = typeof profile;
