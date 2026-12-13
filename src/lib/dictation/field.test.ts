import { describe, expect, it } from 'vitest';

import { captureAt, isFieldBusy, isFieldLocked, splitPreview } from './field';
import { insertDictation } from './insert';

describe('splitPreview', () => {
  it('no preview yet: the value is shown untouched, even over a selection', () => {
    expect(splitPreview('Ma reggel', 0, 2, '')).toEqual({ before: 'Ma reggel', preview: '', after: '' });
    expect(splitPreview('Ma', 2, 2, '   ')).toEqual({ before: 'Ma', preview: '', after: '' });
  });

  it('at the cursor, with the spacing of the final insertion', () => {
    expect(splitPreview('Ma este', 2, 2, 'késő')).toEqual({ before: 'Ma', preview: ' késő', after: ' este' });
    expect(splitPreview('reggel', 0, 0, 'Ma')).toEqual({ before: '', preview: 'Ma ', after: 'reggel' });
  });

  it('replaces the selection, reversed or out of range ends clamped', () => {
    expect(splitPreview('Ma rossz nap', 8, 3, 'jó')).toEqual({ before: 'Ma ', preview: 'jó', after: ' nap' });
    expect(splitPreview('Ma', 10, 10, 'este')).toEqual({ before: 'Ma', preview: ' este', after: '' });
  });

  it('shows what the final text will produce, and leaves the value itself alone', () => {
    const value = 'Ma  este';
    const parts = splitPreview(value, 3, 3, 'késő');
    expect(parts.before + parts.preview + parts.after).toBe(insertDictation(value, 3, 3, 'késő').value);
    expect(parts.before + parts.after).toBe(value);
  });

  it('is not cut to a length limit: only the final text is', () => {
    const long = 'x'.repeat(50);
    expect(splitPreview('', 0, 0, long).preview).toBe(long);
  });
});

describe('isFieldLocked', () => {
  it('locks from the tap until the final text is in', () => {
    expect(isFieldLocked('idle', true)).toBe(true);
    expect(isFieldLocked('recording', false)).toBe(true);
    expect(isFieldLocked('transcribing', false)).toBe(true);
  });

  it('is editable when idle (after the final text) and after a failed post', () => {
    expect(isFieldLocked('idle', false)).toBe(false);
    expect(isFieldLocked('failed', false)).toBe(false);
  });
});

describe('captureAt', () => {
  it('a field never focused: at the end, whatever selection it reports', () => {
    expect(captureAt({ start: 0, end: 0 }, false, 12)).toEqual({ start: 12, end: 12 });
    expect(captureAt({ start: 3, end: 7 }, false, 12)).toEqual({ start: 12, end: 12 });
  });

  it('a focused field: the selection as it is, a caret at 0 included', () => {
    expect(captureAt({ start: 0, end: 0 }, true, 12)).toEqual({ start: 0, end: 0 });
    expect(captureAt({ start: 3, end: 7 }, true, 12)).toEqual({ start: 3, end: 7 });
  });

  it('no element to read: at the end', () => {
    expect(captureAt(null, true, 5)).toEqual({ start: 5, end: 5 });
  });
});

describe('isFieldBusy', () => {
  it('is busy from the tap until the final text is in, and while a failed recording is kept', () => {
    expect(isFieldBusy('idle', true)).toBe(true);
    expect(isFieldBusy('recording', false)).toBe(true);
    expect(isFieldBusy('transcribing', false)).toBe(true);
    expect(isFieldBusy('failed', false)).toBe(true);
  });

  it('is free when idle', () => {
    expect(isFieldBusy('idle', false)).toBe(false);
  });
});
