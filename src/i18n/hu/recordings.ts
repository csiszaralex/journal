import type { Recordings } from '../en/recordings';

export const recordings: Recordings = {
  title: 'Felvételek',
  retention: (days) => `A felvételek és a hangfájljaik a készítésük után ${days} nappal törlődnek.`,
  empty: 'Még nincs felvétel.',
  sources: {
    dictation: 'Diktálás',
    upload: 'Feltöltés',
  },
  audioMissing: 'A hangfájl már nincs meg.',
  transcript: 'Átirat',
  retranscript: 'Új átirat',
  noTranscript: 'Nincs átirat.',
  retranscribe: 'Átírás újra',
  deleteTitle: 'Törlöd a felvételt?',
  deleteDescription: 'A hangfájl és az átiratai törlődnek. A naplóba már bekerült szöveg megmarad.',
};
