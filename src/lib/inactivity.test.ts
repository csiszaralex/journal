import { describe, expect, it } from 'vitest';
import { inactivityPhase, safeReturnPath } from './inactivity';
import { INACTIVITY_TIMEOUT_MS, INACTIVITY_WARNING_BEFORE_MS } from './inactivity-config';

const T0 = 1_800_000_000_000;

describe('inactivityPhase', () => {
  it('is active until the warning starts', () => {
    expect(inactivityPhase(T0, T0)).toEqual({ kind: 'active' });
    expect(inactivityPhase(T0, T0 + INACTIVITY_TIMEOUT_MS - INACTIVITY_WARNING_BEFORE_MS - 1)).toEqual({
      kind: 'active',
    });
  });

  it('counts down the warning in whole seconds, rounded up', () => {
    const warningStart = T0 + INACTIVITY_TIMEOUT_MS - INACTIVITY_WARNING_BEFORE_MS;
    expect(inactivityPhase(T0, warningStart)).toEqual({
      kind: 'warning',
      secondsLeft: INACTIVITY_WARNING_BEFORE_MS / 1000,
    });
    expect(inactivityPhase(T0, T0 + INACTIVITY_TIMEOUT_MS - 1500)).toEqual({ kind: 'warning', secondsLeft: 2 });
  });

  it('expires at the timeout and stays expired, however long the page slept', () => {
    expect(inactivityPhase(T0, T0 + INACTIVITY_TIMEOUT_MS)).toEqual({ kind: 'expired' });
    expect(inactivityPhase(T0, T0 + 5 * INACTIVITY_TIMEOUT_MS)).toEqual({ kind: 'expired' });
  });
});

describe('safeReturnPath', () => {
  it('keeps a path on this site, with its query', () => {
    expect(safeReturnPath('/calendar?month=2026-12')).toBe('/calendar?month=2026-12');
  });

  it('refuses anything that could leave the site', () => {
    for (const value of ['//evil.example', '/\\evil.example', 'https://evil.example', 'calendar', '', null, undefined]) {
      expect(safeReturnPath(value)).toBeNull();
    }
  });
});
