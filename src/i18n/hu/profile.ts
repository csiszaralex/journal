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
    heading: 'Az AI jegyzetei',
    intro:
      'Amit az AI a bejegyzéseidet olvasva észrevett rólad. A kérdéseinél ezeket használja. Ha egyet a sajátodnak tartasz, told át a tényeid közé. Ha nem tetszik, töröld: ugyanezt a jegyzetet az AI nem írhatja le újra, és azt az utasítást kapja, hogy hasonlót se írjon.',
    empty: 'Az AI itt írja a jegyzeteit, miután bejegyzéseket mentesz.',
    offHint: 'Az AI most nem ír új jegyzeteket. Az alábbiak megmaradnak, és tovább használja őket.',
    offHintLink: 'Beállítások',
    createdAt: (when) => `Megírva: ${when}`,
    modifiedAt: (when) => `Utoljára módosítva: ${when}`,
    moveToFacts: 'Áttétel a tényeim közé',
    delete: 'Jegyzet törlése',
    history: (n) => `Előzmények (${n})`,
    earlier: (n) => `Korábbi jegyzetek (${n})`,
    earlierIntro: 'Az általad vagy az AI által törölt, illetve a tényeid közé áttett jegyzetek, az előzményeikkel.',
    ops: { add: 'Felvéve', update: 'Módosítva', delete: 'Az AI törölte', user_delete: 'Te törölted', move: 'Áttéve a tényeid közé' },
    reason: (text) => `Indok: ${text}`,
    fromEntry: (date) => `A ${date} napi bejegyzésből`,
    deletedEntry: (date) => `A ${date} napi bejegyzésből (törölve)`,
    deleteTitle: 'Törlöd ezt a jegyzetet?',
    deleteDescription: 'Az AI többé nem használja. Ugyanezt a jegyzetet nem írhatja le újra, és azt az utasítást kapja, hogy hasonlót se írjon.',
    cannotMove: 'A kérdezési tippet nem lehet a tényeid közé tenni.',
    gone: 'Ez a jegyzet már nincs meg. Töltsd újra az oldalt.',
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
