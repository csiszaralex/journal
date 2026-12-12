import { describe, expect, it } from 'vitest';
import { reminderToken, verifyReminderToken } from './reminder-token';

const SUB = 'kitalalt-sub-1';
const DAY = '2026-05-04';

describe('reminder token', () => {
  it('verifies for the device and day it was issued for', () => {
    expect(verifyReminderToken(reminderToken(SUB, DAY), SUB, DAY)).toBe(true);
  });

  it('is refused for another day', () => {
    expect(verifyReminderToken(reminderToken(SUB, DAY), SUB, '2026-05-05')).toBe(false);
  });

  it('is refused for another device', () => {
    expect(verifyReminderToken(reminderToken(SUB, DAY), 'kitalalt-sub-2', DAY)).toBe(false);
  });

  it('is refused when altered', () => {
    const token = reminderToken(SUB, DAY);
    const flipped = (token[0] === 'A' ? 'B' : 'A') + token.slice(1);
    expect(verifyReminderToken(flipped, SUB, DAY)).toBe(false);
    // Characters outside the base64url alphabet must not be skipped over.
    expect(verifyReminderToken(`${token}!`, SUB, DAY)).toBe(false);
    expect(verifyReminderToken(token.slice(0, -1), SUB, DAY)).toBe(false);
  });

  it('is refused when empty', () => {
    expect(verifyReminderToken('', SUB, DAY)).toBe(false);
  });
});
