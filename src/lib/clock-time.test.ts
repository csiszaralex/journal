import { describe, expect, it } from 'vitest';
import { formatClockTime, parseClockTime } from './clock-time';

describe('parseClockTime', () => {
  it.each([
    ['21:00', 21, 0],
    ['9:05', 9, 5],
    ['2130', 21, 30],
    ['930', 9, 30],
    ['00:00', 0, 0],
    ['23:59', 23, 59],
    [' 7:45 ', 7, 45],
  ])('reads %s', (text, hour, minute) => {
    expect(parseClockTime(text)).toEqual({ hour, minute });
  });

  it.each(['24:00', '12:60', '', 'ab:cd', '1:5', '2460', '12', '1:234'])('refuses %j', (text) => {
    expect(parseClockTime(text)).toBeNull();
  });
});

describe('formatClockTime', () => {
  it('zero-pads and round-trips', () => {
    expect(formatClockTime(9, 5)).toBe('09:05');
    expect(parseClockTime(formatClockTime(9, 5))).toEqual({ hour: 9, minute: 5 });
  });
});
