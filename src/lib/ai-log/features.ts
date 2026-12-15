// What an `ai_calls` row can name as its provider and its feature. Kept apart
// from the logging layer so the schema can import it without server code.

export const AI_PROVIDERS = ['anthropic', 'elevenlabs'] as const;
export type AiProvider = (typeof AI_PROVIDERS)[number];

export const AI_FEATURES = [
  'questions',
  'emotions',
  'profile-questions',
  'profile-notes',
  'dictation-correction',
  'dictation-preview',
  'dictation-final',
] as const;
export type AiFeature = (typeof AI_FEATURES)[number];
