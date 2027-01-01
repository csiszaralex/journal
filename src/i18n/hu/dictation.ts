import type { Dictation } from '../en/dictation';

export const dictation: Dictation = {
  start: 'Diktálás',
  stop: 'Leállítás',
  transcribing: 'Leírás…',
  retry: 'Újra',
  dismiss: 'Felvétel elvetése',
  nothingHeard: 'Nem hallottam semmit.',
  permissionDenied: 'A mikrofon nincs engedélyezve. A böngésző beállításaiban engedélyezheted.',
  noMicrophone: 'Nem találok mikrofont.',
  micBusy: 'A mikrofont most nem lehet használni. Lehet, hogy egy másik alkalmazás használja.',
  startFailed: 'Nem sikerült elindítani a felvételt.',
  truncated: 'A szöveg nem fért el teljesen a mezőben.',
  signInAgain: 'Lejárt a munkamenet. Jelentkezz be újra.',
  uncorrected: 'Javítás nélkül.',
  upload: 'Hangfájl feltöltése',
  uploadTooLong: (minutes: number) => `Legfeljebb ${minutes} perces hangfájl tölthető fel.`,
  uploadTooLarge: (megabytes: number) => `Legfeljebb ${megabytes} MB méretű hangfájl tölthető fel.`,
  uploadBadType: (extensions: string) => `Ez a fájltípus nem tölthető fel. Elfogadott kiterjesztések: ${extensions}.`,
};
