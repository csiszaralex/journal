// Shared config for how many prior journal entries the AI sees when generating
// follow-up questions. Kept free of server/DB imports so the settings UI can
// import these constants without pulling the DB client into the client bundle.

import type { NumericSetting } from '@/lib/numeric-setting';

export const AI_HISTORY_ENTRIES: NumericSetting = {
  key: 'ai_history_entries',
  default: 3,
  min: 1,
  max: 14,
};

