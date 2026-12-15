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
