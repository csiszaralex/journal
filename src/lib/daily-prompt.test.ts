import { describe, expect, it } from 'vitest';
import { getPromptCount, pickDailyPrompt } from './daily-prompt';

describe('pickDailyPrompt', () => {
  it('has index-aligned lists of the same length in every language', () => {
    expect(getPromptCount('hu')).toBeGreaterThan(0);
    expect(getPromptCount('hu')).toBe(getPromptCount('en'));
  });

  it('is stable for a day', () => {
    expect(pickDailyPrompt('2026-05-01', 'en')).toBe(pickDailyPrompt('2026-05-01', 'en'));
  });

  it('returns a prompt for any day in both languages', () => {
    for (const day of ['2026-05-01', '2026-05-02', '2026-12-24']) {
      expect(pickDailyPrompt(day, 'en')).not.toBeNull();
      expect(pickDailyPrompt(day, 'hu')).not.toBeNull();
    }
  });
});
