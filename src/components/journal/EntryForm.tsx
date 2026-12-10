'use client';

import { Button } from '@/components/ui/button';
import { Calendar } from '@/components/ui/calendar';
import { Label } from '@/components/ui/label';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Textarea } from '@/components/ui/textarea';
import type { EntryWithVersion } from '@/db/queries/entries';
import type { EntryKind } from '@/lib/entry-kind';
import type { EntryTemplate } from '@/db/queries/templates';
import { useI18n } from '@/i18n/provider';
import { formatISODay, journalToday, parseISODay } from '@/lib/date';
import { cn } from '@/lib/utils';
import { makeEntryInputSchema } from '@/lib/validation';
import { z } from 'zod';
import { format, addDays } from 'date-fns';
import { CalendarIcon, ChevronLeftIcon, ChevronRightIcon, HistoryIcon, Sparkles } from 'lucide-react';
import Link from 'next/link';
import { useReducer, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { createId } from '@paralleldrive/cuid2';
import { TagCombobox } from './TagCombobox';
import { EmotionCombobox } from './EmotionCombobox';
import { TemplateSelector } from './TemplateSelector';
import { EntryQuestions } from './EntryQuestions';
import { useEntryQuestions } from './useEntryQuestions';
import { useEntryDraft } from './useEntryDraft';
import { SummaryPeriodField } from './SummaryPeriodField';
import { formReducer, stateSnapshot } from './entry-form-state';
import { snapshotsEqual, type EntrySnapshot } from '@/lib/entry-draft';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { OFFLINE_QUEUE_KEY, onQueueFlushed } from '@/lib/offline';
import { suggestEmotionsAction } from '@/actions/emotions';
import { getEntryDatesAction } from '@/actions/entries';

const SCORE_COLORS: Record<number, string> = {
  1: 'bg-red-500 text-white border-red-500',
  2: 'bg-orange-500 text-white border-orange-500',
  3: 'bg-yellow-500 text-white border-yellow-500',
  4: 'bg-green-500 text-white border-green-500',
  5: 'bg-emerald-500 text-white border-emerald-500',
};

interface EntryFormProps {
  entry?: EntryWithVersion;
  onSuccess?: () => void;
  templates?: EntryTemplate[];
  defaultDate?: string;
  initialEntryDates?: string[];
  kind?: EntryKind;
  defaultPeriodStart?: string;
  /** The day's prompt (the one the reminder asked), shown as the placeholder of a
   *  new daily entry so an empty page starts with a question, not a blank. */
  dailyPrompt?: string;
}

export function EntryForm({
  entry,
  onSuccess,
  templates = [],
  defaultDate,
  initialEntryDates = [],
  kind = 'daily',
  defaultPeriodStart,
  dailyPrompt,
}: EntryFormProps) {
  const d = useI18n();
  // The schema's messages are rendered verbatim under the form, so it is built
  // from the dictionary this component already has rather than imported ready
  // made — see the note at the top of `@/lib/validation`.
  const entrySchema = useMemo(() => makeEntryInputSchema(d), [d]);
  const isSummary = kind === 'summary';
  const isEdit = !!entry;
  // The journal's day, not the device's: a phone in another zone must still
  // default to (and reset to) the same day the server pages call today.
  const todayStr = journalToday();
  const router = useRouter();
  const [isPending, setIsPending] = useState(false);
  const [isGeneratingEmotions, setIsGeneratingEmotions] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  const [calendarOpen, setCalendarOpen] = useState(false);
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);
  // Set only after a NEW SUMMARY is queued offline: it stays on screen instead of
  // resetting, so this is what tells the user the save landed — and stops a second
  // submit from queueing a duplicate recap of the same period.
  const [offlineQueued, setOfflineQueued] = useState(false);
  // What the form held when it was queued offline, to tell whether anything was
  // typed since (see the onQueueFlushed effect).
  const queuedSnapshotRef = useRef<EntrySnapshot | null>(null);

  // Dates (yyyy-MM-dd) known to have a saved entry, cached per month ("YYYY-MM").
  // Seeded with the selected month (preloaded server-side); other months are
  // fetched lazily as the date picker is paged.
  const initialMonthKey = (entry?.version.entry_date ?? defaultDate ?? todayStr).slice(0, 7);
  const [entryDatesByMonth, setEntryDatesByMonth] = useState<Record<string, Set<string>>>(
    () => ({ [initialMonthKey]: new Set(initialEntryDates) }),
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

  const initialTagColors = Object.fromEntries(
    (entry?.version.tags ?? []).map((t) => [t.display_name, t.color]),
  );
  const [emotionColorMap, setEmotionColorMap] = useState<Record<string, string>>(
    () => Object.fromEntries((entry?.version.emotions ?? []).map((e) => [e.display_name, e.color])),
  );
  const [emotionEmojiMap, setEmotionEmojiMap] = useState<Record<string, string>>(
    () =>
      Object.fromEntries(
        (entry?.version.emotions ?? [])
          .filter((e): e is typeof e & { emoji: string } => Boolean(e.emoji))
          .map((e) => [e.display_name, e.emoji]),
      ),
  );

  const [state, dispatch] = useReducer(formReducer, {
    entryDate: entry?.version.entry_date ?? defaultDate ?? todayStr,
    periodStart:
      entry?.version.period_start ??
      defaultPeriodStart ??
      entry?.version.entry_date ??
      defaultDate ??
      todayStr,
    textValue: entry?.version.text ?? '',
    moodScore: entry?.version.mood_score ?? undefined,
    energyScore: entry?.version.energy_score ?? undefined,
    tags: entry?.version.tags.map((t) => t.display_name) ?? [],
    tagKey: 0,
    emotions: entry?.version.emotions.map((e) => e.display_name) ?? [],
    emotionKey: 0,
    qaPairs:
      entry?.version.qa_pairs.map((qa) => ({
        question: qa.question,
        answer: qa.answer,
      })) ?? [],
    qaLoading: false,
    qaLoadingIndex: null,
    qaAppending: false,
    qaError: null,
    pendingDraft: null,
  });
  const { questionsProps, confirmProps } = useEntryQuestions(state, dispatch, kind);
  const { discardDraft, markSaved, draftBannerText, handleRestoreDraft, handleDismissDraft } =
    useEntryDraft(state, dispatch, { entry, kind });

  function resetForm() {
    dispatch({ type: 'RESET', todayStr });
  }
  function handleClear() {
    discardDraft();
    dispatch({ type: 'RESET', todayStr });
    setOfflineQueued(false);
    setConfirmClearOpen(false);
  }

  // Both offline paths land here: the one the service worker reports back
  // (data.offline) and the catch fallback that queues the request itself.
  //
  // A queued summary has no server id, so the online redirect to /entry/{id} is
  // unavailable — but resetting would produce exactly what that redirect exists to
  // avoid: a blank today→today form with no sign the save worked. The composed
  // text and range stay on screen instead, marked as queued. Daily entries and
  // edits keep their previous behaviour verbatim.
  function handleOfflineSaved() {
    if (isEdit) {
      toast(d.entry.form.savedOffline, { duration: 4000 });
      // The draft stays deliberately: the update is only QUEUED, not persisted, and
      // the entry on the server is still the old version. Until the queue drains,
      // that draft is the only copy of these edits — and since the form still
      // differs from the saved entry, autosave keeps it current on its own.
      dispatch({ type: 'REFRESH_PICKERS' });
    } else if (isSummary) {
      toast(d.entry.form.summaryQueued, { duration: 4000 });
      // The recap is queued, so the draft has done its job; dropping it also keeps
      // the next visit to /summary/new from restoring text that is already saved.
      discardDraft();
      setOfflineQueued(true);
    } else {
      toast(d.entry.form.savedOffline, { duration: 4000 });
      // The text stays on screen rather than resetting: an afterthought typed into
      // an empty form and saved again would replace the queued entry on sync (the
      // second create becomes an update of the first). Saving the whole text again
      // queues all of it, so nothing is lost.
      discardDraft();
      queuedSnapshotRef.current = stateSnapshot(state, isSummary);
      setOfflineQueued(true);
    }
    onSuccess?.();
  }

  // Once the queue reached the server, a form that still holds exactly what was
  // queued refreshes and shows the saved entry. One that was typed into since
  // stays as it is: a refresh would swap it for the saved entry and drop the new
  // text from the screen, while saving it again updates the entry with all of it.
  const latestSnapshotRef = useRef<EntrySnapshot | null>(null);
  useEffect(() => {
    latestSnapshotRef.current = stateSnapshot(state, isSummary);
  });
  useEffect(() => {
    if (!offlineQueued) return;
    return onQueueFlushed(() => {
      const queued = queuedSnapshotRef.current;
      setOfflineQueued(false);
      if (queued && latestSnapshotRef.current && snapshotsEqual(queued, latestSnapshotRef.current)) {
        router.refresh();
      }
    });
  }, [offlineQueued, router]);

  async function handleGenerateEmotions() {
    setIsGeneratingEmotions(true);
    try {
      const res = await fetch('/api/ai/emotions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          currentEmotions: state.emotions,
          entryContent: state.textValue.trim() || undefined,
        }),
      });
      const data = (await res.json().catch(() => null)) as
        | { emotions?: string[]; error?: string }
        | null;
      if (!res.ok || !data) {
        toast.error(data?.error ?? d.common.networkError);
        return;
      }
      if (!data.emotions || !Array.isArray(data.emotions)) {
        toast.error(data?.error ?? d.common.networkError);
        return;
      }
      const capitalized = data.emotions.map((e) => e.charAt(0).toUpperCase() + e.slice(1));

      // Fetch color/emoji metadata for AI-suggested emotions so chips render with color immediately
      const fetched = await Promise.all(capitalized.map((name) => suggestEmotionsAction({ prefix: name })));
      const newColors: Record<string, string> = {};
      const newEmojis: Record<string, string> = {};
      for (let i = 0; i < capitalized.length; i++) {
        const items = fetched[i]?.data ?? [];
        const match = items.find((e) => e.display_name.toLowerCase() === capitalized[i].toLowerCase());
        if (match) {
          newColors[capitalized[i]] = match.color;
          if (match.emoji) newEmojis[capitalized[i]] = match.emoji;
        }
      }
      if (Object.keys(newColors).length > 0) setEmotionColorMap((prev) => ({ ...prev, ...newColors }));
      if (Object.keys(newEmojis).length > 0) setEmotionEmojiMap((prev) => ({ ...prev, ...newEmojis }));

      dispatch({ type: 'EMOTIONS_AI_ADD', newEmotions: capitalized });
    } catch {
      toast.error(d.common.networkError);
    } finally {
      setIsGeneratingEmotions(false);
    }
  }

  // Ctrl/Cmd+Enter from any field in the form triggers a save. Lives on the
  // <form> so it catches keystrokes bubbling up from the textarea and answer fields.
  function handleFormKeyDown(e: React.KeyboardEvent<HTMLFormElement>) {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      e.preventDefault();
      e.currentTarget.requestSubmit();
    }
  }

  async function handleSubmit(e: React.SyntheticEvent<HTMLFormElement>) {
    e.preventDefault();
    setErrors([]);

    const payload = {
      entry_date: state.entryDate,
      text: state.textValue,
      mood_score: state.moodScore,
      energy_score: state.energyScore,
      tags: JSON.stringify(state.tags),
      emotions: JSON.stringify(state.emotions),
      // Always sent explicitly: an omitted `kind` resolves to 'daily' server-side,
      // which would reject a payload that carries a period_start.
      kind,
      period_start: isSummary ? state.periodStart : null,
    };

    const filledQaPairs = state.qaPairs
      .map((p, i) => ({ position: i, question: p.question, answer: p.answer.trim() }))
      .filter((p) => p.answer.length > 0);

    // Client-side validation
    const validation = entrySchema.safeParse(payload);
    if (!validation.success) {
      setErrors(validation.error.issues.map((i) => i.message));
      return;
    }

    const isEmpty =
      !payload.text &&
      payload.mood_score == null &&
      payload.energy_score == null &&
      state.tags.length === 0 &&
      state.emotions.length === 0 &&
      filledQaPairs.length === 0;
    if (isEmpty && !isEdit) {
      resetForm();
      return;
    }

    const clientId = isEdit ? undefined : createId();
    const payloadWithQa =
      filledQaPairs.length > 0 ? { ...payload, qa_pairs: filledQaPairs } : payload;
    const body = isEdit
      ? JSON.stringify({
          action: 'updateEntry',
          payload: { ...payloadWithQa, entry_id: entry!.id },
          clientId,
        })
      : JSON.stringify({ action: 'createEntry', payload: payloadWithQa, clientId });

    setIsPending(true);
    try {
      const res = await fetch('/api/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body,
      });

      const data = (await res.json().catch(() => ({ ok: false }))) as {
        ok: boolean;
        offline?: boolean;
        error?: string;
        id?: string;
      };

      if (data.ok && data.offline) {
        handleOfflineSaved();
      } else if (data.ok) {
        router.refresh();
        if (!isEdit) {
          discardDraft();
          // A new summary is written on its own route, so resetting would leave
          // a blank today→today form with no sign the save worked. Land on the
          // saved entry instead. A daily entry stays on screen as it is: the
          // refresh above re-keys the home page's form on the saved entry's id,
          // so it turns into the edit form with the same text. Resetting first
          // emptied the textarea until then, which read as the text being lost.
          if (isSummary && data.id) {
            toast(d.entry.form.summarySaved);
            router.push(`/entry/${data.id}`);
          } else {
            toast(d.common.saved);
          }
        } else {
          markSaved();
          dispatch({ type: 'REFRESH_PICKERS' });
          toast(d.common.saved);
        }
        onSuccess?.();
      } else {
        setErrors([data.error ?? d.common.unexpectedError]);
      }
    } catch {
      if (!navigator.onLine) {
        // SW may not be controlling this page yet (first load / hard refresh),
        // so save to a client-side queue as a guaranteed safety net.
        try {
          const pendingSchema = z.string().array();
          const parsedQueue = pendingSchema.safeParse(JSON.parse(localStorage.getItem(OFFLINE_QUEUE_KEY) ?? '[]'));
          const pending = parsedQueue.success ? parsedQueue.data : [];
          pending.push(body);
          localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(pending));
        } catch {
          /* ignore storage errors */
        }
        handleOfflineSaved();
      } else {
        setErrors([d.common.networkError]);
      }
    } finally {
      setIsPending(false);
    }
  }

  const calendarDate = parseISODay(state.entryDate);

  // Shift the entry date by ±1 day. Navigates the same way picking a day in the
  // calendar does, so the server loads any existing entry for the new date.
  function shiftDate(days: number) {
    const next = format(addDays(calendarDate, days), 'yyyy-MM-dd');
    router.push(`/?date=${next}`);
  }

  return (
    <form onSubmit={handleSubmit} onKeyDown={handleFormKeyDown} className='flex flex-col gap-4'>
      {/* Header: label + version + template picker + date picker */}
      <div className='flex items-center justify-between gap-2'>
        <div className='flex items-center gap-1.5'>
          <span className='text-xs font-medium uppercase tracking-wider text-muted-foreground'>
            {isSummary
              ? isEdit
                ? d.entry.form.heading.editSummary
                : d.entry.form.heading.newSummary
              : isEdit
                ? d.entry.form.heading.editEntry
                : d.entry.form.heading.newEntry}
          </span>
          {isEdit && entry && (
            <Link
              href={`/entry/${entry.id}/history`}
              className='inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-xs text-muted-foreground transition-colors hover:bg-muted hover:text-foreground'
            >
              <HistoryIcon className='size-3' />
              {d.common.versionLabel(entry.version.version_number)}
            </Link>
          )}
          {!isEdit && (
            <TemplateSelector
              templates={templates}
              onSelect={(t) => dispatch({ type: 'APPLY_TEMPLATE', template: t })}
            />
          )}
        </div>
        {isSummary ? (
          // A summary's range is form state, not a route — so no ±1-day navigation here.
          <SummaryPeriodField
            from={state.periodStart}
            to={state.entryDate}
            onChange={({ from, to }) => dispatch({ type: 'SET_PERIOD', from, to })}
            disabled={isPending}
          />
        ) : (
          <div className='flex items-center gap-0.5'>
            <button
              type='button'
              onClick={() => shiftDate(-1)}
              aria-label={d.entry.form.previousDay}
              className='inline-flex size-7 cursor-pointer items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground'
            >
              <ChevronLeftIcon className='size-4' />
            </button>
            <Popover open={calendarOpen} onOpenChange={setCalendarOpen}>
              <PopoverTrigger
                type='button'
                className='inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-md px-2 text-xs text-muted-foreground transition-colors hover:bg-muted hover:text-foreground'
              >
                <CalendarIcon className='size-3' />
                {formatISODay(state.entryDate, d.dates.dayInput, d.dates.locale)}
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
              aria-label={d.entry.form.nextDay}
              className='inline-flex size-7 cursor-pointer items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground'
            >
              <ChevronRightIcon className='size-4' />
            </button>
          </div>
        )}
      </div>

      {/* Unsaved-changes offer (edit only) — never applied without being asked for. */}
      {state.pendingDraft && (
        <div className='flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-muted/30 px-3 py-2'>
          <p className='text-xs text-muted-foreground'>{draftBannerText}</p>
          <div className='flex items-center gap-1.5'>
            <Button type='button' variant='outline' size='xs' onClick={handleRestoreDraft}>
              {d.entry.form.restoreDraft}
            </Button>
            <Button
              type='button'
              variant='ghost'
              size='xs'
              onClick={handleDismissDraft}
              className='text-muted-foreground'
            >
              {d.entry.form.dismissDraft}
            </Button>
          </div>
        </div>
      )}

      {/* Textarea */}
      <div>
        <Textarea
          name='text'
          value={state.textValue}
          onChange={(e) => dispatch({ type: 'SET_TEXT', text: e.target.value })}
          placeholder={
            (!isSummary && !isEdit && dailyPrompt) || d.common.entryTextPlaceholder
          }
          className='min-h-35 resize-none border-muted/60 bg-muted/20 text-base leading-relaxed placeholder:text-muted-foreground/40 focus-visible:border-ring focus-visible:bg-muted/40'
        />
      </div>

      {/* AI questions */}
      <EntryQuestions {...questionsProps} />
      <ConfirmDialog {...confirmProps} />

      {/* Mood */}
      <div className='flex items-center gap-3'>
        <Label
          className={cn('shrink-0 text-xs text-muted-foreground', isSummary ? 'w-40' : 'w-14')}
        >
          {d.entry.form.moodLabel(isSummary)}
        </Label>
        <div className='flex gap-1.5'>
          {[1, 2, 3, 4, 5].map((s) => (
            <button
              key={s}
              type='button'
              onClick={() =>
                dispatch({ type: 'SET_MOOD', score: state.moodScore === s ? undefined : s })
              }
              className={cn(
                'size-7 cursor-pointer rounded-full border text-xs font-medium transition-all',
                state.moodScore === s
                  ? SCORE_COLORS[s]
                  : 'border-border text-muted-foreground hover:bg-muted',
              )}
            >
              {s}
            </button>
          ))}
        </div>
      </div>

      {/* Energy */}
      <div className='flex items-center gap-3'>
        <Label
          className={cn('shrink-0 text-xs text-muted-foreground', isSummary ? 'w-40' : 'w-14')}
        >
          {d.entry.form.energyLabel(isSummary)}
        </Label>
        <div className='flex gap-1.5'>
          {[1, 2, 3, 4, 5].map((s) => (
            <button
              key={s}
              type='button'
              onClick={() =>
                dispatch({ type: 'SET_ENERGY', score: state.energyScore === s ? undefined : s })
              }
              className={cn(
                'size-7 cursor-pointer rounded-full border text-xs font-medium transition-all',
                state.energyScore === s
                  ? SCORE_COLORS[s]
                  : 'border-border text-muted-foreground hover:bg-muted',
              )}
            >
              {s}
            </button>
          ))}
        </div>
      </div>

      {/* Tags */}
      <div className='flex flex-col gap-1.5'>
        <Label className='text-xs text-muted-foreground'>{d.entry.form.tagsLabel}</Label>
        <TagCombobox
          key={state.tagKey}
          name='tags'
          defaultValue={state.tags}
          initialColors={initialTagColors}
          onValueChange={(tags) => dispatch({ type: 'SET_TAGS', tags })}
        />
      </div>

      {/* Emotions */}
      <div className='flex flex-col gap-1.5'>
        <div className='flex items-center justify-between'>
          <Label className='text-xs text-muted-foreground'>{d.entry.form.emotionsLabel}</Label>
          <Button
            type='button'
            variant='ghost'
            size='xs'
            onClick={handleGenerateEmotions}
            disabled={isGeneratingEmotions}
            className='text-muted-foreground'
          >
            <Sparkles className='size-3' />
            {isGeneratingEmotions ? d.common.generating : d.entry.form.aiSuggest}
          </Button>
        </div>
        <EmotionCombobox
          key={state.emotionKey}
          name='emotions'
          defaultValue={state.emotions}
          initialColors={emotionColorMap}
          initialEmojis={emotionEmojiMap}
          onValueChange={(emotions) => dispatch({ type: 'SET_EMOTIONS', emotions })}
        />
      </div>

      {/* Actions row */}
      <div className='flex items-center justify-between gap-2'>
        {errors.length > 0 ? (
          <p className='text-xs text-destructive'>{errors[0]}</p>
        ) : offlineQueued ? (
          // A new entry saved offline, see handleOfflineSaved.
          <p className='text-xs text-muted-foreground'>
            {isSummary ? d.entry.form.summaryQueuedNotice : d.entry.form.dailyQueuedNotice}
          </p>
        ) : (
          <span />
        )}
        <div className='flex items-center gap-2'>
          {!isEdit && (
            <>
              <Button type='button' variant='ghost' size='sm' onClick={() => setConfirmClearOpen(true)}>
                {d.common.clear}
              </Button>
              <ConfirmDialog
                open={confirmClearOpen}
                onOpenChange={setConfirmClearOpen}
                title={d.entry.form.clearTitle}
                description={d.entry.form.clearDescription}
                confirmLabel={d.common.clear}
                onConfirm={handleClear}
              />
            </>
          )}
          <Button type='submit' disabled={isPending || (offlineQueued && isSummary)} size='sm'>
            {isPending
              ? d.common.saving
              : isEdit
                ? d.entry.form.saveChanges
                : d.entry.form.addEntry}
          </Button>
        </div>
      </div>
    </form>
  );
}
