import type { Calendar } from '../en/calendar';

export const calendar: Calendar = {
  previousMonth: 'Előző hónap',
  nextMonth: 'Következő hónap',

  dayLabel: (date, hasEntry, mood) =>
    !hasEntry
      ? `${date}, nincs bejegyzés`
      : mood == null
        ? `${date}, van bejegyzés`
        : `${date}, van bejegyzés, hangulat ${mood} az 5-ből`,

  openEntry: 'Bejegyzés megnyitása',
  noEntries: 'Nincs bejegyzés erre a napra.',
};
