import type { AiLog } from '../en/ai-log';

export const aiLog: AiLog = {
  title: 'AI napló',

  allFeatures: 'Minden funkció',
  allProviders: 'Minden szolgáltató',
  filterButton: 'Szűrés',

  // The keys are the stored values and never change; only the labels do.
  features: {
    questions: 'Kérdések',
    emotions: 'Érzelmek',
    'profile-questions': 'Profilkérdések',
    'profile-notes': 'Profiljegyzetek',
    'dictation-correction': 'Diktálás javítása',
    'dictation-preview': 'Diktálás előnézete',
    'dictation-final': 'Diktálás',
  },

  providers: {
    anthropic: 'Claude',
    elevenlabs: 'ElevenLabs',
  },

  // Hungarian counts without a plural: "1 hívás", "12 hívás".
  summary: {
    calls: (n) => `${n} hívás`,
    credits: (used, limit) => `${used} / ${limit} kredit`,
    unknownCost: (n) => `${n} ismeretlen költségű`,
  },

  rowCredits: (n) => `${n} kredit`,
  unknownCost: 'ismeretlen',
  ok: 'OK',

  resultCount: (n) => `${n} hívás`,
  pageIndicator: (page, totalPages) => `${page}. oldal / ${totalPages}`,

  details: 'Részletek',
  systemPrompt: 'Rendszerprompt',
  systemPrompts: 'Rendszerpromptok',
  userMessage: 'Felhasználói üzenet',
  expansionDrift: 'A hivatkozott szövegek a hívás óta megváltoztak. A mostani változatuk látszik, nem az, amit elküldtünk.',
  response: 'Válasz',
  usage: 'Tokenek és hang',
  meta: 'metaadatok',

  inputTokens: 'Bemenet',
  outputTokens: 'Kimenet',
  thinkingTokens: 'ebből gondolkodás',
  cacheReadTokens: 'Gyorsítótár olvasás',
  cacheWriteTokens: 'Gyorsítótár írás',
  stopReason: 'Leállás oka',
  audioLength: 'Hang hossza',
  audioSize: 'Hang mérete',

  sourceEntry: (day, version) => `${day}, ${version}. verzió`,
  sourceProfile: (version) => `Profil, ${version}. verzió`,
  sourceNote: (kind, when) => `AI-jegyzet (${kind}), ${when}`,
};
