import { describe, expect, it } from 'vitest';
import { actionFailure } from './action-result';

describe('actionFailure', () => {
  it('is null for a success', () => {
    expect(actionFailure({}, 'hiba')).toBeNull();
  });

  it('prefers the server error', () => {
    expect(actionFailure({ serverError: 'Nem sikerult' }, 'hiba')).toBe('Nem sikerult');
  });

  it('finds the first field message', () => {
    const validationErrors = { _errors: [], name: { _errors: ['Adj nevet'] } };
    expect(actionFailure({ validationErrors }, 'hiba')).toBe('Adj nevet');
  });

  it('falls back when there is nothing to show', () => {
    expect(actionFailure(undefined, 'hiba')).toBe('hiba');
    expect(actionFailure({ validationErrors: {} }, 'hiba')).toBe('hiba');
  });
});
