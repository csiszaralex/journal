import type { Profile } from '../en/profile';

export const profile: Profile = {
  title: 'Rólam',

  intro:
    'Írd le magadról, ami segíthet a naplónak személyre szabott kérdéseket feltenni, pl. a munkád, a családod, a hobbijaid, a rendszeres szokásaid.',

  bio: {
    heading: 'Szabad leírás',
    placeholder: 'Pl. étterem tulajdonos vagyok, két gyermekem van, rendszeresen futok…',
  },

  qa: {
    heading: 'Kérdések és válaszok',
    answerPlaceholder: 'Válaszolj röviden…',
    generate: 'Kérdések generálása',
  },

  facts: {
    heading: 'Saját tényeim',
    placeholder: 'Egy rövid tény rólad, pl. két gyermekem van',
    add: 'Hozzáadás',
    delete: 'Tény törlése',
    empty: 'A tény nem lehet üres.',
    deleteTitle: 'Törlöd ezt a tényt?',
    deleteDescription: 'A tény elvész.',
  },

  aiNotes: {
    kinds: { value: 'Érték', situation: 'Élethelyzet', interest: 'Érdeklődés', asking: 'Kérdezési tipp' },
  },

  historyLink: 'Verzióelőzmények',

  history: {
    title: 'Profil előzményei',
    backToProfile: 'Vissza a profilhoz',
    versionCount: (n) => `${n} verzió`,
    startedAt: (when) => `Kezdete: ${when}`,
    modifiedAt: (when) => `Utolsó módosítás: ${when}`,
    sentToAi: 'Elküldve az AI-nak',
    qaCount: (n) => `Kérdések és válaszok (${n})`,
    unanswered: 'Megválaszolatlan',
    factCount: (n) => `Saját tényeim (${n})`,
    empty: 'Még nincs profilverzió.',
  },
};
