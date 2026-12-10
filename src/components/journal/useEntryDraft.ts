'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type Dispatch } from 'react';
import type { EntryWithVersion } from '@/db/queries/entries';
import { useI18n } from '@/i18n/provider';
import {
  draftKey,
  draftPeriod,
  draftSchema,
  draftSnapshot,
  editDraftKey,
  snapshotsEqual,
  versionSnapshot,
  type DraftPayload,
  type EntrySnapshot,
} from '@/lib/entry-draft';
import type { EntryKind } from '@/lib/entry-kind';
import { stateSnapshot, type FormAction, type FormState } from './entry-form-state';

/**
 * The entry form's local draft: restoring it on mount (silently for a new
 * entry, through the banner for an edit), autosaving it while the form differs
 * from what is saved, writing it at once when the page is hidden, and warning
 * before an edit with unsaved changes is closed.
 *
 * The form calls back in twice: `discardDraft` when what the draft protected is
 * gone (cleared, or queued offline), and `markSaved` once an edit is saved.
 */
export function useEntryDraft(
  state: FormState,
  dispatch: Dispatch<FormAction>,
  { entry, kind }: { entry: EntryWithVersion | undefined; kind: EntryKind },
) {
  const d = useI18n();
  const isSummary = kind === 'summary';
  const isEdit = !!entry;
  const draftSaveRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // The debounced draft write still waiting, so it can run at once when the page
  // is hidden or the form unmounts instead of being lost with the timer.
  const pendingDraftWriteRef = useRef<(() => void) | null>(null);
  // True once this mount's autosave effect has run once. Guards against the
  // autosave effect deleting a just-restored draft before the restore re-render
  // commits (both effects run on the same mount, restore's dispatch is async).
  const hydratedRef = useRef(false);
  // An unmount ends the mount, so the next mount must skip its first autosave run
  // again. Refs survive the unmount and remount that React's StrictMode stages in
  // development; without this, the remount's autosave run would act before the
  // restore's dispatch commits and delete the draft the banner is offering.
  useEffect(
    () => () => {
      hydratedRef.current = false;
    },
    [],
  );
  // True once the draft restore has run for this mount. Restore is a mount-time
  // action, not a reaction to the end date: in summary mode entryDate is edited
  // in place, and re-running would overwrite what the user is typing now with
  // the draft saved under the date they just came back to.
  const restoredRef = useRef(false);

  // What the entry prop says the server holds, recomputed when a refresh delivers a
  // new version. Null for new entries — they have nothing to be dirty against.
  const loadedSnapshot = useMemo(() => (entry ? versionSnapshot(entry.version) : null), [entry]);

  // What a successful save has just sent, tagged with the version the form was
  // showing when it went out. router.refresh() only delivers the new version a
  // moment later, and until it lands the form would still be compared against the
  // OLD one — looking dirty, arming the unload warning and autosaving a draft for
  // changes that are already saved. The tag makes this self-expiring: as soon as the
  // prop moves past that version number the real snapshot takes over again, so a
  // newer version arriving from anywhere else is never masked.
  const [justSaved, setJustSaved] = useState<{
    afterVersion: number;
    snapshot: EntrySnapshot;
  } | null>(null);
  const savedSnapshot =
    entry && justSaved && justSaved.afterVersion === entry.version.version_number
      ? justSaved.snapshot
      : loadedSnapshot;

  // Note there is no "has content" test here: emptying a saved entry's text is a
  // legitimate edit worth keeping a draft for, and content that matches the entry
  // is worth nothing. Only difference matters.
  const isDirty = !!savedSnapshot && !snapshotsEqual(stateSnapshot(state, isSummary), savedSnapshot);

  // The single source of truth for which key this form owns. The save effect, the
  // restore path, discardDraft and handleClear all go through it, so the edit and
  // new-entry modes can never read, overwrite or clear each other's draft.
  const currentDraftKey = entry ? editDraftKey(entry.id) : draftKey(kind, state.entryDate);

  // Drop the draft for the current key and cancel any autosave still pending —
  // a debounced write landing afterwards would resurrect what was just discarded.
  function discardDraft() {
    if (draftSaveRef.current) {
      clearTimeout(draftSaveRef.current);
      draftSaveRef.current = null;
    }
    pendingDraftWriteRef.current = null;
    localStorage.removeItem(currentDraftKey);
  }

  // An edit was saved with exactly what the form holds now.
  function markSaved() {
    // The edits are persisted now, so the draft has nothing left to protect —
    // and a banner still offering it would be lying about what is unsaved.
    discardDraft();
    // Compare against what was just sent rather than the version still in the
    // prop, so the form stops counting as dirty immediately and nothing
    // rewrites the key that was just cleared. Same snapshot rules as the
    // dirty check, which already mirror what the server stores.
    setJustSaved({
      afterVersion: entry!.version.version_number,
      snapshot: stateSnapshot(state, isSummary),
    });
    dispatch({ type: 'DRAFT_DISMISSED' });
  }

  // Apply a stored draft to the form. Both modes go through the one RESTORE_DRAFT
  // action; only the trigger differs — automatic on mount for a new entry, the
  // banner's button for an edit.
  const applyDraft = useCallback(
    (d: DraftPayload) => {
      const range = draftPeriod(d, isSummary);
      dispatch({
        type: 'RESTORE_DRAFT',
        text: d.text ?? '',
        moodScore: d.mood ?? undefined,
        energyScore: d.energy ?? undefined,
        date: range?.to,
        periodStart: range?.from,
        // An edit draft says exactly which lists it holds, empty ones included: the
        // user may have deleted every tag, and `?? state.tags` would quietly put
        // them back. A new-entry draft has nothing to undo, so an empty list stays
        // undefined there and the reducer keeps the current (also empty) value.
        tags: isEdit ? (d.tags ?? []) : d.tags?.length ? d.tags : undefined,
        emotions: isEdit ? (d.emotions ?? []) : d.emotions?.length ? d.emotions : undefined,
        qaPairs: isEdit ? (d.qaPairs ?? []) : d.qaPairs?.length ? d.qaPairs : undefined,
      });
    },
    [isEdit, isSummary, dispatch],
  );

  // Take the draft the banner is offering. Its content is read from state, not from
  // localStorage: autosave may have overwritten the key in the meantime with the
  // edits made while the banner was up, and what was offered is what must be applied.
  function handleRestoreDraft() {
    if (state.pendingDraft) applyDraft(state.pendingDraft);
  }

  function handleDismissDraft() {
    discardDraft();
    dispatch({ type: 'DRAFT_DISMISSED' });
  }

  // Handle the stored draft on mount.
  //
  // New entry: adopt it silently — scoped to the selected day for a daily entry, to
  // the single unsaved-summary slot for a summary. A single dispatch keeps the state
  // update atomic.
  //
  // Edit: never adopt it silently. The saved entry is what the user is looking at,
  // so replacing it with older text unasked would read as data loss. The draft is
  // only OFFERED, via the banner, and applied when the user says so.
  useEffect(() => {
    // Once per mount only. In daily mode the date changes by navigation, which
    // remounts anyway; in summary mode it changes in place, and a second run
    // would restore a stale draft over the text being written.
    if (restoredRef.current) return;
    restoredRef.current = true;
    try {
      const raw = localStorage.getItem(currentDraftKey);
      if (!raw) return;
      const parsed = draftSchema.safeParse(JSON.parse(raw));
      if (!parsed.success) return;
      const d = parsed.data;
      if (isEdit) {
        // A draft that matches the entry as saved has nothing to recover — it is
        // what a write that raced the save left behind. Drop it rather than asking
        // the user about a no-op change.
        if (savedSnapshot && snapshotsEqual(draftSnapshot(d, isSummary), savedSnapshot)) {
          localStorage.removeItem(currentDraftKey);
          return;
        }
        dispatch({ type: 'DRAFT_OFFERED', draft: d });
        return;
      }
      if (
        !d.text &&
        d.mood == null &&
        d.energy == null &&
        !d.tags?.length &&
        !d.emotions?.length &&
        !d.qaPairs?.length
      )
        return;
      applyDraft(d);
    } catch {
      /* ignore malformed draft */
    }
  }, [isEdit, isSummary, currentDraftKey, savedSnapshot, applyDraft, dispatch]);

  // Auto-save draft to localStorage (debounced 2s). The key is the day for a new
  // daily entry, the fixed summary slot for a new summary — so editing the range can
  // no longer strand a draft under a key nothing clears — and the entry id for an
  // edit.
  //
  // What counts as worth saving differs per mode: a new entry needs content, an edit
  // needs to DIFFER from the entry as saved. Emptying a saved entry's text is a real
  // change to protect, and text that matches the entry protects nothing.
  useEffect(() => {
    // Skip the first run of this mount: the restore effect runs first but its
    // dispatch has not committed yet, so state still looks like the empty form (new)
    // or the pristine entry (edit). Acting now would delete the draft the restore
    // path is about to load or offer.
    if (!hydratedRef.current) {
      hydratedRef.current = true;
      return;
    }
    const key = currentDraftKey;
    if (isEdit) {
      if (!isDirty) {
        // The banner is still up, so the user has not answered it yet: an untouched
        // form matching the entry is the expected state while they decide, and
        // deleting the key here would pull the offer out from under them on the very
        // next render (a picker re-emitting its value is enough to re-run this).
        if (state.pendingDraft) return;
        // Edits undone — what is on screen is what is saved, nothing left to recover.
        pendingDraftWriteRef.current = null;
        localStorage.removeItem(key);
        return;
      }
    } else {
      const hasContent =
        state.textValue ||
        state.moodScore !== undefined ||
        state.energyScore !== undefined ||
        state.tags.length > 0 ||
        state.emotions.length > 0 ||
        state.qaPairs.length > 0;
      if (!hasContent) {
        // Day cleared of content — drop any stale draft so it reopens clean.
        pendingDraftWriteRef.current = null;
        localStorage.removeItem(key);
        return;
      }
    }
    if (draftSaveRef.current) clearTimeout(draftSaveRef.current);
    const writeDraft = () => {
      pendingDraftWriteRef.current = null;
      localStorage.setItem(
        key,
        JSON.stringify({
          text: state.textValue,
          mood: state.moodScore ?? null,
          energy: state.energyScore ?? null,
          tags: state.tags,
          emotions: state.emotions,
          qaPairs: state.qaPairs,
          // Persisted only for summaries: their key is fixed, so both ends of the
          // period have to travel with the text — otherwise a reload would pair the
          // restored text with a period the user never picked. Both stay undefined
          // for daily drafts, so JSON.stringify omits them and the stored daily
          // payload is unchanged.
          periodStart: isSummary ? state.periodStart : undefined,
          entryDate: isSummary ? state.entryDate : undefined,
          // Edit drafts only: the version the edits were written on top of, so a
          // later restore can say the entry has moved on since (saved from another
          // tab or device). Undefined for new entries, so their payload is unchanged.
          baseVersion: entry?.version.version_number,
          savedAt: Date.now(),
        }),
      );
    };
    pendingDraftWriteRef.current = writeDraft;
    draftSaveRef.current = setTimeout(writeDraft, 2000);
    return () => {
      if (draftSaveRef.current) clearTimeout(draftSaveRef.current);
    };
  }, [state.textValue, state.moodScore, state.energyScore, state.entryDate, state.periodStart, state.tags, state.emotions, state.qaPairs, state.pendingDraft, isEdit, isDirty, isSummary, currentDraftKey, entry]);

  // Write a waiting draft at once when the page goes to the background (switching
  // app, locking the phone, closing the PWA) or the form unmounts (navigating away):
  // the last two seconds of typing would otherwise be lost with the timer.
  useEffect(() => {
    const flushDraft = () => {
      if (draftSaveRef.current) clearTimeout(draftSaveRef.current);
      pendingDraftWriteRef.current?.();
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') flushDraft();
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('pagehide', flushDraft);
    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('pagehide', flushDraft);
      flushDraft();
    };
  }, []);

  // Warn on tab close / reload while an edit has unsaved changes. The draft itself
  // survives either way; the prompt is the only thing that can stop the user from
  // walking away without realising. New entries get no prompt: their draft is
  // restored automatically on the next visit, so there is nothing to warn about.
  useEffect(() => {
    if (!isEdit || !isDirty) return;
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      // preventDefault is what triggers the prompt in current browsers; returnValue
      // keeps older ones asking too.
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [isEdit, isDirty]);

  // The draft banner's text. The longer wording is used only when the entry moved
  // on since the draft was written — saved from another tab or device, or synced
  // from the offline queue. Restoring is still allowed, but it overwrites work the
  // draft never saw, so that version names both. Two whole sentences rather than
  // one with a clause appended: a language may want the warning somewhere else in
  // it entirely.
  const draftBannerText =
    entry &&
    state.pendingDraft?.baseVersion !== undefined &&
    state.pendingDraft.baseVersion !== entry.version.version_number
      ? d.entry.form.draftBannerOutdated(
          state.pendingDraft.baseVersion,
          entry.version.version_number,
        )
      : d.entry.form.draftBanner;

  return { discardDraft, markSaved, draftBannerText, handleRestoreDraft, handleDismissDraft };
}
