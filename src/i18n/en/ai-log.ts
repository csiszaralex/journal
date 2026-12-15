/**
 * The AI log page: the month picker, the filter bar, the summary per provider,
 * and each call's row with its disclosure.
 *
 * Model names, outcome codes, stop reasons and the prompts themselves are
 * stored values and stay as they are. The month picker's arrows borrow
 * `calendar.previousMonth` and `calendar.nextMonth`; the pagination and the
 * empty state are `common.previous`, `common.next` and `common.noResults`.
 */
export const aiLog = {
  /** The page heading; `settings.cards.aiLog` is the card that opens it. */
  title: 'AI log',

  /** The filter bar: the feature and provider selects and the submit. Each
   *  select's first option clears it; its value is the empty string. */
  allFeatures: 'All features',
  allProviders: 'All providers',
  filterButton: 'Filter',

  /** Display names for the features, keyed by the stored value
   *  (`AI_FEATURES` in src/lib/ai-log/features.ts). */
  features: {
    questions: 'Questions',
    emotions: 'Emotions',
    'profile-questions': 'Profile questions',
    'profile-notes': 'Profile notes',
    'dictation-correction': 'Dictation correction',
    'dictation-preview': 'Dictation preview',
    'dictation-final': 'Dictation',
  },

  /** The providers by their product names, keyed by the stored value
   *  (`AI_PROVIDERS`). The same in every language. */
  providers: {
    anthropic: 'Claude',
    elevenlabs: 'ElevenLabs',
  },

  /** The summary above the list, one line per provider. The numbers come in
   *  already formatted for the language. */
  summary: {
    calls: (n: number) => `${n} ${n === 1 ? 'call' : 'calls'}`,
    /** Against the plan's monthly credits (`SCRIBE_MONTHLY_CREDITS`). */
    credits: (used: string, limit: string) => `${used} / ${limit} credits`,
    /** Calls whose cost is not known: not in the sum, and not counted as 0. */
    unknownCost: (n: number) => `${n} with unknown cost`,
  },

  /** A Scribe row's credits, next to its USD. The number comes in formatted. */
  rowCredits: (n: string) => `${n} credits`,
  /** A row's cost when it is not known. */
  unknownCost: 'unknown',
  /** A row's outcome when the call succeeded; any other outcome is its stored code. */
  ok: 'OK',

  /** How many calls the filter matched, above the list. */
  resultCount: (n: number) => `${n} ${n === 1 ? 'call' : 'calls'}`,
  pageIndicator: (page: number, totalPages: number) => `Page ${page} of ${totalPages}`,

  /** The disclosure under a row and its sections. */
  details: 'Details',
  systemPrompt: 'System prompt',
  /** The section after the list: each distinct system prompt on the page,
   *  once. A row's details link to its prompt there by the short hash. */
  systemPrompts: 'System prompts',
  userMessage: 'User message',
  /** Above a user message whose quoted texts no longer expand to what was
   *  sent (its hash does not match): the texts shown are today's. */
  expansionDrift: 'The quoted texts have changed since this call; they are shown as they are now, not as they were sent.',
  response: 'Reply',
  usage: 'Tokens and audio',
  meta: 'metadata',

  /** The token and audio breakdown. */
  inputTokens: 'Input',
  outputTokens: 'Output',
  thinkingTokens: 'of which thinking',
  cacheReadTokens: 'Cache read',
  cacheWriteTokens: 'Cache write',
  stopReason: 'Stop reason',
  audioLength: 'Audio length',
  audioSize: 'Audio size',

  /** The label on a passage of the user message that was stored as a
   *  reference: where its text came from. `day` is already formatted. */
  sourceEntry: (day: string, version: number) => `${day}, version ${version}`,
  sourceProfile: (version: number) => `Profile, version ${version}`,
  /** `kind` is the localized note kind (`profile.aiNotes.kinds`), `when` the formatted date. */
  sourceNote: (kind: string, when: string) => `AI note (${kind}), ${when}`,
};

export type AiLog = typeof aiLog;
