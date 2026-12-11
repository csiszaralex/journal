'use client';

import { Button } from '@/components/ui/button';
import { useI18n } from '@/i18n/provider';
import { inactivityPhase, LAST_ACTIVITY_KEY, type InactivityPhase } from '@/lib/inactivity';
import { signOutForInactivity, signOutManually } from '@/lib/sign-out';
import { useCallback, useEffect, useRef, useState } from 'react';

// `input` counts too: dictation and other input methods fill a field without
// a key press.
const ACTIVITY_EVENTS = ['mousemove', 'mousedown', 'keydown', 'touchstart', 'scroll', 'click', 'input'] as const;

/** How often the phase is recomputed while the page is open. */
const CHECK_EVERY_MS = 1000;

/** The longest a tab keeps its activity to itself before sharing it: other
 *  tabs see it well before any warning, and a moving mouse does not write to
 *  localStorage on every event. */
const SHARE_EVERY_MS = 5000;

function readSharedActivity(): number | null {
  const value = Number(localStorage.getItem(LAST_ACTIVITY_KEY));
  return Number.isFinite(value) && value > 0 ? value : null;
}

/**
 * Signs the device out after INACTIVITY_TIMEOUT_MS without activity in any tab,
 * with a warning card for the last minute.
 *
 * Idle time is measured on the wall clock, from the shared last-activity time
 * (see LAST_ACTIVITY_KEY), never by a timer left running: a phone freezes timers
 * in the background, and a frozen timer either fired the moment the page came
 * back or was reset by the touch that brought it back. Now opening the app,
 * bringing it back, or touching it after the timeout all sign out alike, and
 * the sign-in page returns to the page that was open.
 */
export function InactivityTimer() {
  const d = useI18n();
  const lastActivity = useRef(0);
  const lastShared = useRef(0);
  const signingOut = useRef(false);
  const [phase, setPhase] = useState<InactivityPhase>({ kind: 'active' });

  const signOutNow = useCallback(() => {
    if (signingOut.current) return;
    signingOut.current = true;
    void signOutForInactivity();
  }, []);

  const markActive = useCallback((now: number) => {
    lastActivity.current = now;
    if (now - lastShared.current >= SHARE_EVERY_MS) {
      localStorage.setItem(LAST_ACTIVITY_KEY, String(now));
      lastShared.current = now;
    }
    setPhase((prev) => (prev.kind === 'active' ? prev : { kind: 'active' }));
  }, []);

  /** The phase now, with another tab's later activity taken into account. */
  const currentPhase = useCallback((now: number): InactivityPhase => {
    const own = inactivityPhase(lastActivity.current, now);
    if (own.kind === 'active') return own;
    const stored = readSharedActivity();
    if (stored === null || stored <= lastActivity.current) return own;
    // A time ahead of the clock (the clock was set back) counts as now, so it
    // cannot keep a session alive for longer than the timeout.
    const shared = Math.min(stored, now);
    lastActivity.current = shared;
    return inactivityPhase(shared, now);
  }, []);

  const check = useCallback(() => {
    const next = currentPhase(Date.now());
    if (next.kind === 'expired') {
      signOutNow();
      return;
    }
    setPhase((prev) =>
      prev.kind === next.kind &&
      (prev.kind !== 'warning' || next.kind !== 'warning' || prev.secondsLeft === next.secondsLeft)
        ? prev
        : next,
    );
  }, [currentPhase, signOutNow]);

  // Activity after the timeout signs out rather than reviving the session: it
  // is someone picking up a device that has been idle too long.
  const onActivity = useCallback(() => {
    const now = Date.now();
    if (currentPhase(now).kind === 'expired') {
      signOutNow();
      return;
    }
    markActive(now);
  }, [currentPhase, markActive, signOutNow]);

  useEffect(() => {
    const now = Date.now();
    const shared = readSharedActivity();
    // Opening the app after the timeout (the page was closed, or reloaded)
    // signs out too. The sign-in page removes the key, so a fresh sign-in is
    // not caught by this.
    if (shared !== null && inactivityPhase(shared, now).kind === 'expired') {
      signOutNow();
      return;
    }
    lastActivity.current = now;
    lastShared.current = now;
    localStorage.setItem(LAST_ACTIVITY_KEY, String(now));

    const onVisible = () => {
      if (document.visibilityState === 'visible') check();
    };
    ACTIVITY_EVENTS.forEach((e) => window.addEventListener(e, onActivity, { passive: true }));
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('pageshow', check);
    const interval = setInterval(check, CHECK_EVERY_MS);
    return () => {
      ACTIVITY_EVENTS.forEach((e) => window.removeEventListener(e, onActivity));
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('pageshow', check);
      clearInterval(interval);
    };
  }, [check, onActivity, signOutNow]);

  if (phase.kind !== 'warning') return null;

  const warning = d.nav.inactivity.body(phase.secondsLeft);

  return (
    <div className='fixed bottom-4 right-4 z-50 w-72 rounded-xl border border-border bg-card p-4 shadow-2xl animate-in slide-in-from-bottom-2 duration-300'>
      <div className='space-y-3'>
        <div className='space-y-1'>
          <p className='text-sm font-semibold'>{d.nav.inactivity.title}</p>
          {/* Tabular figures keep the sentence from shifting as the number
              ticks down; the language decides where in it the number falls. */}
          <p className='text-xs text-muted-foreground'>
            {warning.before}
            <span className='font-medium tabular-nums text-foreground'>{warning.emphasis}</span>
            {warning.after}
          </p>
        </div>
        <div className='flex gap-2'>
          <Button onClick={onActivity} size='sm' className='flex-1'>
            {d.nav.inactivity.stayLoggedIn}
          </Button>
          <Button onClick={() => void signOutManually()} size='sm' variant='ghost'>
            {d.nav.signOut}
          </Button>
        </div>
      </div>
    </div>
  );
}
