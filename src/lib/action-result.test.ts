import { describe, expect, it } from 'vitest';
import { actionFailure, attemptAction } from './action-result';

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

describe('attemptAction', () => {
  const messages = { unexpectedError: 'hiba', networkError: 'halozat' };

  it('is null for a success', async () => {
    expect(await attemptAction(async () => ({}), messages)).toBeNull();
  });

  it('reports a failed action', async () => {
    expect(await attemptAction(async () => ({ serverError: 'Nem sikerult' }), messages)).toBe('Nem sikerult');
  });

  it('reads a thrown call as a network failure', async () => {
    expect(
      await attemptAction(async () => {
        throw new TypeError('Failed to fetch');
      }, messages),
    ).toBe('halozat');
  });
});
