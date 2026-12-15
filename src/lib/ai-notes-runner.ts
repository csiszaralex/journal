// The profile notes writer: after a recent entry is saved, the model reads the
// entries and its notes and returns operations, which are checked
// (planNoteOps) and stored (applyNoteOps). Runs in the web process only, after
// the save has answered (`after` in src/app/api/sync/route.ts); the worker
// never imports it.

import { listLiveNotes, listRecentlyRejected, applyNoteOps } from '@/db/queries/ai-notes';
import type { EntryWithVersion } from '@/db/queries/entries';
import { lockCurrentProfileVersion } from '@/db/queries/profile';
import { getBooleanSetting, getNumericSetting } from '@/db/queries/settings';
import type { Locale } from '@/i18n/locales';
import { getAnthropicClient } from '@/lib/ai/anthropic';
import { AI_HISTORY_ENTRIES } from '@/lib/ai/history-config';
import { askOptionsFor, QUESTIONS_MODEL } from '@/lib/ai/model-config';
import { answeredPairs, entryRefs, profileRefs, recentEntries, toPriorDay } from '@/lib/ai/prompt-context';
import { profileNotesRequest } from '@/lib/ai/prompts/profile-notes';
import { askLogged } from '@/lib/ai-log/logged';
import { refToken } from '@/lib/ai-log/placeholders';
import { planNoteOps } from '@/lib/ai-notes';
import {
  AI_NOTES_ENABLED,
  AI_NOTES_MAX,
  AI_NOTES_RECENT_DAYS,
  AI_NOTES_REJECTED_SHOWN,
} from '@/lib/ai-notes-config';
import { daysBetweenISO, journalDayOf } from '@/lib/date';

const LOG_TAG = '[ai/profile-notes]';

type Job = { saved: EntryWithVersion; locale: Locale; now: Date };

/**
 * At most one run in progress (`active`) and one waiting (`pending`), so two
 * quick saves never write the same notes at once, and each run reads the
 * notes as the previous one left them. A save that arrives while one is
 * waiting replaces its job (the newest saved version and its locale win), so
 * an offline replay of many saves costs at most two calls. A run never
 * rejects (see runOnce), so a failure never blocks the next one.
 */
let active: Promise<void> | null = null;
let pending: { job: Job; done: Promise<void> } | null = null;

function start(job: Job): Promise<void> {
  const run: Promise<void> = runOnce(job.saved, job.locale, job.now).finally(() => {
    if (active === run) active = null;
  });
  active = run;
  return run;
}

/**
 * Lets the model update its notes after `saved` was saved. Waits for the run
 * in progress, if any; replaces the waiting save, if any (see `pending`), and
 * then resolves when that run has finished. A save `worthRunning` turns down
 * returns at once and never touches the queue. The notes are written
 * in `locale`, which the caller resolves: this uses no request API (headers,
 * cookies), so it can run inside `after` or anywhere else. Never rejects:
 * every failure is logged by its name only.
 */
export function updateProfileNotes(
  saved: EntryWithVersion,
  locale: Locale,
  now: Date = new Date(),
): Promise<void> {
  if (!worthRunning(saved, now)) return Promise.resolve();
  const job = { saved, locale, now };
  // Checked first: between a run's end and the waiting one's start, `active`
  // is already null while `pending` is still set.
  if (pending) {
    pending.job = job;
    return pending.done;
  }
  if (!active) return start(job);
  const slot = { job, done: Promise.resolve() };
  slot.done = active.then(() => {
    pending = null;
    return start(slot.job);
  });
  pending = slot;
  return slot.done;
}

/**
 * Whether `saved` calls for a run at all: the setting is on, the saved entry
 * is dated at most AI_NOTES_RECENT_DAYS before today's journal day (the
 * journal day of `now`, the save), and the saved version has something
 * written (text or an answered question). Checked before the queue, so a save
 * that would be skipped never replaces a waiting one. A failed check counts
 * as no, logged by its name only.
 */
function worthRunning(saved: EntryWithVersion, now: Date): boolean {
  try {
    if (!getBooleanSetting(AI_NOTES_ENABLED)) return false;
    // A summary's entry_date is its end date, the day its period closed.
    if (daysBetweenISO(saved.version.entry_date, journalDayOf(now)) > AI_NOTES_RECENT_DAYS) return false;
    // Nothing written, nothing to learn from.
    return saved.version.text.trim() !== '' || answeredPairs(saved).length > 0;
  } catch (err) {
    console.error(LOG_TAG, err instanceof Error ? err.name : 'exception');
    return false;
  }
}

async function runOnce(saved: EntryWithVersion, locale: Locale, now: Date): Promise<void> {
  try {
    // Checked again: the setting may have been switched off while this waited.
    if (!getBooleanSetting(AI_NOTES_ENABLED)) return;
    const today = journalDayOf(now);

    const live = listLiveNotes();
    const rejected = listRecentlyRejected(AI_NOTES_REJECTED_SHOWN);
    const window = recentEntries({
      toDate: today,
      size: getNumericSetting(AI_HISTORY_ENTRIES),
      // The saved entry is added below, marked, wherever its date falls.
      skip: (e) => e.id === saved.id,
    });
    const entries = [...window, saved].sort((a, b) =>
      a.version.entry_date.localeCompare(b.version.entry_date),
    );
    // Locked right before the call, so the log's profile references stay valid.
    const profile = lockCurrentProfileVersion();

    const request = profileNotesRequest(locale, {
      today,
      bio: profile?.bio ?? '',
      profileQa: profile?.qa ?? [],
      profileFacts: profile?.facts ?? [],
      liveNotes: live,
      rejectedNotes: rejected,
      entries: entries.map((e) => ({ ...toPriorDay(e), justSaved: e.id === saved.id })),
    });
    const refs = [
      ...entryRefs(entries),
      ...(profile ? profileRefs(profile) : []),
      ...live.map((n) => ({ token: refToken('ne', n.lastEventId, 'text'), value: n.text })),
      ...rejected.map((n) => ({ token: refToken('ne', n.eventId, 'text'), value: n.text })),
    ];

    const answer = await askLogged(
      'profile-notes',
      getAnthropicClient(),
      QUESTIONS_MODEL,
      request,
      askOptionsFor(request),
      { refs, meta: { live: live.length, entries: entries.length } },
    );
    if (!answer.ok) {
      // Not answer.detail: it is the model's text, built from entries and notes.
      console.error(LOG_TAG, answer.error, answer.stopReason);
      return;
    }

    // Planned against the notes as they are now: the user may have deleted
    // one while the model was answering. Nothing awaits between this read and
    // the write, so the plan holds when it is applied.
    const { proposed, kept } = answer.data.ops;
    const planned = planNoteOps(listLiveNotes(), kept, AI_NOTES_MAX);
    applyNoteOps(planned, {
      entryVersionId: saved.version.id,
      aiCallId: answer.callId,
      now: Date.now(),
    });
    console.log(
      JSON.stringify({
        evt: 'ai-notes.run',
        proposed,
        applied: planned.length,
        dropped: proposed - planned.length,
      }),
    );
  } catch (err) {
    // Name only: an SDK error can carry the request body (entries, notes).
    console.error(LOG_TAG, err instanceof Error ? err.name : 'exception');
  }
}
