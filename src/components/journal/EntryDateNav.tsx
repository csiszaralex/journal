'use client';

import { Calendar } from '@/components/ui/calendar';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { getEntryDatesAction } from '@/actions/entries';
import { useI18n } from '@/i18n/provider';
import { formatISODay, parseISODay } from '@/lib/date';
import { addDays, format } from 'date-fns';
import { CalendarIcon, ChevronLeftIcon, ChevronRightIcon } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useRef, useState } from 'react';

/**
 * The daily entry's date: ±1-day arrows around a calendar popover. Every way
 * of picking a day navigates to it, so the server loads that day's entry (or
 * an empty form) instead of this form moving its own date.
 */
export function EntryDateNav({
  entryDate,
  initialEntryDates,
  disabled,
}: {
  entryDate: string;
  /** The days of `entryDate`'s month that have an entry, preloaded by the server. */
  initialEntryDates: string[];
  /** Holds the form on this day, e.g. while a field is dictating. */
  disabled?: boolean;
}) {
  const d = useI18n();
  const router = useRouter();
  const [calendarOpen, setCalendarOpen] = useState(false);

  // Dates (yyyy-MM-dd) known to have a saved entry, cached per month ("YYYY-MM").
  // Seeded with the selected month (preloaded server-side); other months are
  // fetched lazily as the date picker is paged.
  const [entryDatesByMonth, setEntryDatesByMonth] = useState<Record<string, Set<string>>>(
    () => ({ [entryDate.slice(0, 7)]: new Set(initialEntryDates) }),
  );
  const loadingMonthsRef = useRef<Set<string>>(new Set());

  async function ensureMonthLoaded(month: Date) {
    const key = format(month, 'yyyy-MM');
    if (entryDatesByMonth[key] || loadingMonthsRef.current.has(key)) return;
    loadingMonthsRef.current.add(key);
    try {
      const res = await getEntryDatesAction({ month: key });
      const dates = res?.data ?? [];
      setEntryDatesByMonth((prev) => ({ ...prev, [key]: new Set(dates) }));
    } finally {
      loadingMonthsRef.current.delete(key);
    }
  }

  // A day is "empty" only once its month is loaded and it has no entry — so days
  // in not-yet-loaded months don't flash dimmed before data arrives.
  const isEmptyDay = (date: Date) => {
    const set = entryDatesByMonth[format(date, 'yyyy-MM')];
    return set ? !set.has(format(date, 'yyyy-MM-dd')) : false;
  };

  const calendarDate = parseISODay(entryDate);

  // Shift the entry date by ±1 day. Navigates the same way picking a day in the
  // calendar does, so the server loads any existing entry for the new date.
  function shiftDate(days: number) {
    const next = format(addDays(calendarDate, days), 'yyyy-MM-dd');
    router.push(`/?date=${next}`);
  }

  return (
    <div className='flex items-center gap-0.5'>
      <button
        type='button'
        onClick={() => shiftDate(-1)}
        disabled={disabled}
        aria-label={d.entry.form.previousDay}
        className='touch-target inline-flex size-7 cursor-pointer items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:pointer-events-none disabled:opacity-50'
      >
        <ChevronLeftIcon className='size-4' />
      </button>
      <Popover open={calendarOpen} onOpenChange={setCalendarOpen}>
        <PopoverTrigger
          type='button'
          disabled={disabled}
          className='touch-target inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-md px-2 text-xs text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:pointer-events-none disabled:opacity-50'
        >
          <CalendarIcon className='size-3' />
          {formatISODay(entryDate, d.dates.dayInput, d.dates.locale)}
        </PopoverTrigger>
        <PopoverContent className='w-auto p-0' align='end'>
          <Calendar
            mode='single'
            locale={d.dates.locale}
            selected={calendarDate}
            defaultMonth={calendarDate}
            onMonthChange={ensureMonthLoaded}
            modifiers={{ empty: isEmptyDay }}
            modifiersClassNames={{ empty: '[&_button]:text-muted-foreground/50' }}
            onSelect={(day) => {
              if (day) {
                const dateStr = format(day, 'yyyy-MM-dd');
                setCalendarOpen(false);
                // Navigate to the chosen day so the server can load any existing
                // entry for that date into the form (or render an empty new-entry form).
                router.push(`/?date=${dateStr}`);
              }
            }}
          />
        </PopoverContent>
      </Popover>
      <button
        type='button'
        onClick={() => shiftDate(1)}
        disabled={disabled}
        aria-label={d.entry.form.nextDay}
        className='touch-target inline-flex size-7 cursor-pointer items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:pointer-events-none disabled:opacity-50'
      >
        <ChevronRightIcon className='size-4' />
      </button>
    </div>
  );
}
