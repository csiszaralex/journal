// Invented inputs for the model comparison (see run.ts). No real journal text:
// every entry, name and answer here is made up, in the shape the routes read
// from the database.

import type { Locale } from '@/i18n/locales';
import type { EmotionsInput } from '@/lib/ai/prompts/emotions';
import type { PriorDay, QuestionsInput } from '@/lib/ai/prompts/questions';

export type Fixture =
  | { id: string; route: 'questions'; locale: Locale; input: QuestionsInput }
  | { id: string; route: 'emotions'; locale: Locale; input: EmotionsInput }
  | { id: string; route: 'profile-questions'; locale: Locale; input: string[] };

const day = (
  entry_date: string,
  text: string,
  tagNames: string[],
  emotionNames: string[],
  qaPairs: PriorDay['qaPairs'] = [],
): PriorDay => ({ entry_date, kind: 'daily', period_start: null, text, tagNames, emotionNames, qaPairs });

const WEEK: PriorDay[] = [
  day(
    '2026-12-07',
    'Hétfő, és máris csúszik a negyedéves riport. Bence szerint péntekig meglesz, de az adatok fele még hiányzik a pénzügytől. Este futni akartam, de esett, így csak nyújtottam egy kicsit.',
    ['munka', 'sport'],
    ['feszült', 'fáradt'],
  ),
  day(
    '2026-12-08',
    'Délelőtt végre megjöttek a számok, délután háromig egyhuzamban dolgoztam. Anya hívott, hogy Juli hétvégén hazajön Bécsből, szombatra ebédet szervez. Örülök, csak a riport miatt nem tudom, ráérek-e.',
    ['munka', 'család'],
    ['megkönnyebbült', 'bizonytalan'],
  ),
  day(
    '2026-12-09',
    'Ma reggel lefutottam az 5 kilométert, 31 perc, ez a legjobb idő ősz óta. A riportból hiányzik még az összefoglaló. Este elkezdtem újraolvasni a Mestert és Margaritát.',
    ['sport', 'munka', 'olvasás'],
    ['büszke', 'nyugodt'],
    [{ question: 'Mi segített ma reggel kimozdulni a futáshoz?', answer: 'Előző este kikészítettem a ruhát, így nem volt kifogás.' }],
  ),
];

const POPULAR = [
  'nyugodt', 'fáradt', 'hálás', 'feszült', 'boldog', 'szorongó', 'elégedett',
  'ingerült', 'motivált', 'magányos', 'kíváncsi', 'csalódott', 'büszke', 'bizonytalan',
];

const NO_PROFILE = { bio: '', profileQa: [], profileFacts: [], notes: [] };

const questionsBase = {
  referenceDate: '2026-12-10',
  priorDays: WEEK,
  count: 3,
  gapThreshold: 7,
  summary: null,
  ...NO_PROFILE,
};

export const FIXTURES: Fixture[] = [
  // Questions: 8 cases.
  { id: 'q1-plain', route: 'questions', locale: 'hu', input: questionsBase },
  {
    id: 'q2-draft',
    route: 'questions',
    locale: 'hu',
    input: {
      ...questionsBase,
      todayText: 'Reggel leadtam a riportot, Bence megköszönte. Délután fájt a fejem.',
    },
  },
  {
    id: 'q3-existing',
    route: 'questions',
    locale: 'hu',
    input: {
      ...questionsBase,
      count: 1,
      existingQuestions: [
        'Sikerült végül befejezni a riport összefoglalóját?',
        'Hogyan tervezed a szombati ebédet Julival a riport mellett?',
      ],
    },
  },
  {
    id: 'q4-rejected',
    route: 'questions',
    locale: 'hu',
    input: {
      ...questionsBase,
      count: 1,
      rejectedQuestions: [
        'Hogy ment ma a futás a tegnapi rekord után?',
        'Mennyit haladtál ma a Mester és Margaritával?',
      ],
    },
  },
  {
    id: 'q5-gap',
    route: 'questions',
    locale: 'hu',
    input: { ...questionsBase, referenceDate: '2026-12-21' },
  },
  {
    id: 'q6-first-entry',
    route: 'questions',
    locale: 'hu',
    input: {
      ...questionsBase,
      priorDays: [],
      bio: 'Harmincas szoftverfejlesztő vagyok, Szegeden élek a párommal és egy macskával.',
      profileFacts: [{ text: 'Két évvel ezelőtt kezdtem el futni.' }],
      profileQa: [
        { question: 'Mivel töltöd szívesen a hétvégéidet?', answer: 'Túrázással a Mátrában, ha van időnk.' },
        { question: 'Van olyan szokásod, amin dolgozol?', answer: 'Kevesebbet szeretnék telefonozni este.' },
      ],
    },
  },
  {
    id: 'q7-summary',
    route: 'questions',
    locale: 'hu',
    input: {
      ...questionsBase,
      referenceDate: '2026-12-24',
      summary: {
        periodStart: '2026-12-10',
        periodEnd: '2026-12-24',
        intentions: [
          { text: 'Leadni a negyedéves riportot', status: 'done', due_date: '2026-12-12' },
          { text: 'Hetente háromszor futni', status: 'open', due_date: null },
        ],
      },
    },
  },
  {
    id: 'q8-english',
    route: 'questions',
    locale: 'en',
    input: {
      ...questionsBase,
      count: 2,
      priorDays: [
        day('2026-12-08', 'Long day at the clinic. Two colleagues off sick, so I covered the evening shift too.', ['work'], ['exhausted']),
        day('2026-12-09', '', ['home'], ['tired', 'grateful'], [
          { question: 'What did you do to recover after the double shift?', answer: 'Slept ten hours and made soup with Tom.' },
        ]),
      ],
    },
  },

  // Emotions: 8 cases.
  {
    id: 'e1-joy',
    route: 'emotions',
    locale: 'hu',
    input: { popularEmotions: POPULAR, currentEmotions: [], entryContent: 'Ma jött a hír, hogy felvettek a mesterképzésre! Egész nap vigyorogtam, este pizzával ünnepeltünk.' },
  },
  {
    id: 'e2-anxious',
    route: 'emotions',
    locale: 'hu',
    input: { popularEmotions: POPULAR, currentEmotions: ['szorongó'], entryContent: 'Holnap lesz az éves értékelés, és nem tudom, mit mondjak arról a projektről, ami elcsúszott. Alig ettem valamit.' },
  },
  {
    id: 'e3-mixed',
    route: 'emotions',
    locale: 'hu',
    input: { popularEmotions: POPULAR, currentEmotions: [], entryContent: 'Elköltözött a legjobb barátom Hollandiába. Örülök neki, mert erre vágyott, de már most hiányzik.' },
  },
  {
    id: 'e4-empty-draft',
    route: 'emotions',
    locale: 'hu',
    input: { popularEmotions: POPULAR, currentEmotions: ['fáradt', 'ingerült'] },
  },
  {
    id: 'e5-long',
    route: 'emotions',
    locale: 'hu',
    input: {
      popularEmotions: POPULAR,
      currentEmotions: ['elégedett'],
      entryContent:
        'Reggel hét órakor keltem, és szokás szerint elsőként a telefonomat néztem meg, amit utána meg is bántam, mert egy kellemetlen e-mail várt a bérbeadótól a fűtésszámláról. Ezután elmentem dolgozni, ahol végül egész jól alakult a nap: a csapattal sikerült lezárni a régóta húzódó migrációt, és a vezetőm külön megdicsérte a tesztelést. Ebédnél Petrával beszélgettünk a karácsonyi tervekről, és rájöttem, hogy idén nem akarok hazautazni, ami egyszerre volt felszabadító és bűntudatot keltő. Délután még elintéztem a bérbeadóval a számlát, kiderült, hogy félreértés volt. Este főztem egy lencselevest, és hosszú idő után végre zenét hallgattam úgy, hogy közben nem csináltam mást.',
    },
  },
  {
    id: 'e6-english-in-hu',
    route: 'emotions',
    locale: 'hu',
    input: { popularEmotions: POPULAR, currentEmotions: [], entryContent: 'Finally finished the marathon. My legs are destroyed but I could cry from happiness.' },
  },
  {
    id: 'e7-obvious-taken',
    route: 'emotions',
    locale: 'hu',
    input: { popularEmotions: POPULAR, currentEmotions: ['szomorú', 'magányos', 'csalódott'], entryContent: 'Senki nem emlékezett a születésnapomra a munkahelyen.' },
  },
  {
    id: 'e8-no-history',
    route: 'emotions',
    locale: 'hu',
    input: { popularEmotions: [], currentEmotions: [], entryContent: 'Első bejegyzés. Kicsit furcsa ide írni, de kíváncsi vagyok, mi lesz belőle.' },
  },

  // Profile questions: 4 cases.
  { id: 'p1-none', route: 'profile-questions', locale: 'hu', input: [] },
  {
    id: 'p2-few',
    route: 'profile-questions',
    locale: 'hu',
    input: ['Mivel foglalkozol jelenleg?', 'Kikkel élsz együtt?', 'Mivel töltöd szívesen a hétvégéidet?'],
  },
  {
    id: 'p3-many',
    route: 'profile-questions',
    locale: 'hu',
    input: [
      'Mivel foglalkozol jelenleg?',
      'Kikkel élsz együtt?',
      'Mivel töltöd szívesen a hétvégéidet?',
      'Melyik városban élsz, és mióta?',
      'Van háziállatod?',
      'Milyen sportot űzöl rendszeresen?',
      'Hogyan néz ki egy átlagos reggeled?',
      'Milyen nyelveken beszélsz?',
      'Ki a legfontosabb ember az életedben?',
      'Min dolgozol mostanában a legszívesebben?',
    ],
  },
  { id: 'p4-english', route: 'profile-questions', locale: 'en', input: ['What do you do for a living?', 'Where do you live?'] },
];
