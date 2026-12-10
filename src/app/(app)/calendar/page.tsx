export const dynamic = 'force-dynamic';

import { requirePageSession } from '@/lib/auth';
import { EntryCard } from '@/components/journal/EntryCard';
import { MonthSwipe } from '@/components/journal/MonthSwipe';
import { buttonVariants } from '@/components/ui/button';
import {
  getCalendarData,
  getEntry,
  getSummaryRanges,
  listEntries,
  type EntryWithVersion,
} from '@/db/queries/entries';
import { getDict } from '@/i18n/request';
import {
  formatISODay,
  isISODay,
  isISOMonth,
  journalToday,
  monthRangeISO,
  parseISODay,
} from '@/lib/date';
import { cn } from '@/lib/utils';
import {
  addMonths,
  eachDayOfInterval,
  endOfMonth,
  format,
  getDay,
  startOfMonth,
  subMonths,
} from 'date-fns';
import { ChevronLeftIcon, ChevronRightIcon, PlusIcon } from 'lucide-react';
import Link from 'next/link';

type SearchParams = Promise<{ month?: string; day?: string }>;

const MOOD_BG: Record<number, string> = {
  1: 'bg-rose-200 dark:bg-rose-300',
  2: 'bg-orange-200 dark:bg-orange-300',
  3: 'bg-amber-200 dark:bg-amber-300',
  4: 'bg-lime-200 dark:bg-lime-300',
  5: 'bg-emerald-200 dark:bg-emerald-300',
};

const MOOD_TEXT: Record<number, string> = {
  1: 'text-rose-950',
  2: 'text-orange-950',
  3: 'text-amber-950',
  4: 'text-lime-950',
  5: 'text-emerald-950',
};

export default async function CalendarPage({ searchParams }: { searchParams: SearchParams }) {
  await requirePageSession();
  const { month, day } = await searchParams;
  const d = await getDict();
  const today = journalToday();

  // No ?month → the month today falls in, in the app's zone. Parsing today's own
  // date string keeps the default month from flipping around midnight when the
  // server's zone is ahead of or behind APP_TZ.
  // Both params are hand-editable; one that is not a real month or day is
  // ignored rather than reaching date-fns as an Invalid Date (a 500).
  const monthDate = parseISODay(isISOMonth(month) ? month + '-01' : today);
  const monthStart = startOfMonth(monthDate);
  const monthEnd = endOfMonth(monthDate);
  const monthKey = format(monthStart, 'yyyy-MM');
  const prevMonthKey = format(subMonths(monthStart, 1), 'yyyy-MM');
  const nextMonthKey = format(addMonths(monthStart, 1), 'yyyy-MM');

  // One entry per day → per-day mood + first 3 emotion emojis.
  const monthRange = monthRangeISO(monthKey);
  const calData = getCalendarData(monthRange.from, monthRange.to);

  const dateMap = new Map<
    string,
    { mood: number | null; emojis: string[]; emotionColors: string[] }
  >();
  for (const row of calData) {
    dateMap.set(row.entry_date, {
      mood: row.mood_score,
      emojis: row.emojis,
      emotionColors: row.emotionColors,
    });
  }

  // Every summary overlapping this month — drives both the faint band under the
  // days a summary covers and the selected-day panel below.
  const summaryRanges = getSummaryRanges(monthRange.from, monthRange.to);

  // Ranges can start before or end after the visible month, so clamp to the
  // month before expanding.
  const summaryDates = new Set<string>();
  for (const r of summaryRanges) {
    const start = parseISODay(r.period_start);
    const end = parseISODay(r.entry_date);
    for (const covered of eachDayOfInterval({
      start: start < monthStart ? monthStart : start,
      end: end > monthEnd ? monthEnd : end,
    })) {
      summaryDates.add(format(covered, 'yyyy-MM-dd'));
    }
  }

  const days = eachDayOfInterval({ start: monthStart, end: monthEnd });
  // Mon-first: Mon=0 … Sun=6
  const firstDow = (getDay(monthStart) + 6) % 7;

  const selectedDay = isISODay(day) ? day : null;
  const dayEntries = selectedDay
    ? listEntries({ from_date: selectedDay, to_date: selectedDay, page_size: 50 })
    : [];

  // listEntries matches a summary only on its entry_date (the range's last day),
  // so every other banded day would open an empty panel under the band with no
  // route to the recap. Add the summaries whose period covers the selected day —
  // the band's own source of truth — skipping the one already listed when the day
  // is the range's end. Daily entries keep their position and order.
  const coveringSummaries: EntryWithVersion[] = selectedDay
    ? summaryRanges
        .filter(
          (r) =>
            r.period_start <= selectedDay &&
            selectedDay <= r.entry_date &&
            !dayEntries.some((e) => e.id === r.id),
        )
        .map((r) => getEntry(r.id))
        .filter((e): e is EntryWithVersion => e !== null)
    : [];
  const panelEntries = [...dayEntries, ...coveringSummaries];

  return (
    <>
      {/* Month navigation */}
      <div className='flex items-center justify-between'>
        <Link
          href={`/calendar?month=${prevMonthKey}`}
          aria-label={d.calendar.previousMonth}
          className='flex size-8 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground'
        >
          <ChevronLeftIcon className='size-4' />
        </Link>
        <h1 className='text-lg font-semibold tracking-tight'>
          {format(monthStart, d.dates.monthYear, { locale: d.dates.locale })}
        </h1>
        <Link
          href={`/calendar?month=${nextMonthKey}`}
          aria-label={d.calendar.nextMonth}
          className='flex size-8 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground'
        >
          <ChevronRightIcon className='size-4' />
        </Link>
      </div>

      {/* Calendar — comfortable, centered. Swipe left/right to change month on touch. */}
      <MonthSwipe
        prevHref={`/calendar?month=${prevMonthKey}`}
        nextHref={`/calendar?month=${nextMonthKey}`}
        className='mx-auto max-w-md'
      >
        {/* Weekday headers */}
        <div className='grid grid-cols-7 mb-1'>
          {d.dates.weekdayInitials.map((initial, i) => (
            <div
              key={i}
              className='py-1 text-center text-[10px] font-medium uppercase tracking-wider text-muted-foreground'
            >
              {initial}
            </div>
          ))}
        </div>

        {/* Day cells */}
        <div className='grid grid-cols-7 gap-px overflow-hidden rounded-xl bg-border'>
          {Array.from({ length: firstDow }).map((_, i) => (
            <div key={`pad-${i}`} className='bg-background h-20' />
          ))}

          {days.map((cell) => {
            const dateStr = format(cell, 'yyyy-MM-dd');
            const data = dateMap.get(dateStr);
            const isSelected = selectedDay === dateStr;
            const isToday = dateStr === today;
            const hasEntry = data != null;
            const moodBg = data?.mood != null ? MOOD_BG[data.mood] : null;
            const moodText = data?.mood != null ? MOOD_TEXT[data.mood] : null;
            const emojis = data?.emojis ?? [];
            const emotionColors = data?.emotionColors ?? [];

            return (
              <Link
                key={dateStr}
                href={
                  isSelected
                    ? `/calendar?month=${monthKey}`
                    : `/calendar?month=${monthKey}&day=${dateStr}`
                }
                aria-label={d.calendar.dayLabel(
                  formatISODay(dateStr, d.dates.dayLong, d.dates.locale),
                  hasEntry,
                  data?.mood ?? null,
                )}
                aria-current={isToday ? 'date' : undefined}
                className={cn(
                  'group relative flex h-20 flex-col px-1.5 py-1 transition-colors',
                  moodBg ?? 'bg-background',
                  moodBg ? 'hover:opacity-90' : 'hover:bg-muted/60',
                  isSelected && !moodBg && 'bg-muted',
                  isSelected && 'ring-2 ring-inset ring-primary/60',
                  !isSelected && isToday && 'ring-1 ring-inset ring-primary/50',
                  summaryDates.has(dateStr) && 'border-b-2 border-amber-400/50',
                )}
              >
                {/* Day number */}
                <span
                  className={cn(
                    'text-xs font-medium leading-none tabular-nums',
                    moodText
                      ? moodText
                      : isToday
                        ? 'text-primary font-semibold'
                        : hasEntry
                          ? 'text-foreground'
                          : 'text-muted-foreground/50',
                  )}
                >
                  {format(cell, 'd')}
                </span>

                {/* Primary emoji + emotion color dots */}
                {(emojis[0] || emotionColors.length > 0) && (
                  <div className='mt-auto flex flex-col items-center gap-0.5'>
                    {emojis[0] && (
                      <span className='emoji text-xl leading-none' aria-hidden>
                        {emojis[0]}
                      </span>
                    )}
                    {emotionColors.length > 0 && (
                      <div className='flex gap-0.5'>
                        {emotionColors.map((color, i) => (
                          <span
                            key={`${color}-${i}`}
                            aria-hidden='true'
                            className='block size-1.5 rounded-full'
                            style={{ backgroundColor: color }}
                          />
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </Link>
            );
          })}
        </div>

        {/* Legend: built from MOOD_BG, the colours the cells actually use, so the
            two cannot drift apart again. The last swatch is a day with an entry
            but no mood. */}
        <div className='mt-3 flex items-center justify-center gap-3 flex-wrap'>
          {[
            ...Object.entries(MOOD_BG).map(([mood, color]) => ({ color, label: mood })),
            { color: 'bg-background', label: '—' },
          ].map(({ color, label }) => (
            <div key={label} className='flex items-center gap-1'>
              <div className={cn('size-2.5 rounded-sm border border-border', color)} />
              <span className='text-[10px] text-muted-foreground'>{label}</span>
            </div>
          ))}
        </div>
      </MonthSwipe>

      {/* Selected day */}
      {selectedDay && (
        <div className='space-y-3'>
          <div className='flex items-center justify-between'>
            <h2 className='text-sm font-medium'>
              {formatISODay(selectedDay, d.dates.dayLong, d.dates.locale)}
            </h2>
            <Link
              href={`/?date=${selectedDay}`}
              className={cn(buttonVariants({ size: 'sm', variant: 'outline' }), 'h-7 gap-1.5 text-xs')}
            >
              <PlusIcon className='size-3' />
              {d.calendar.openEntry}
            </Link>
          </div>

          {panelEntries.length === 0 ? (
            <p className='py-2 text-sm text-muted-foreground/60'>{d.calendar.noEntries}</p>
          ) : (
            panelEntries.map((entry) => <EntryCard key={entry.id} entry={entry} today={today} />)
          )}
        </div>
      )}
    </>
  );
}

