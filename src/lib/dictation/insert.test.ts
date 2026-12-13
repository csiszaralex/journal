import { describe, expect, it } from 'vitest';

import { insertDictation } from './insert';

describe('insertDictation', () => {
  it('empty field', () => {
    expect(insertDictation('', 0, 0, 'Szia')).toEqual({ value: 'Szia', cursor: 4, truncated: false });
  });

  it('after a word', () => {
    expect(insertDictation('Ma', 2, 2, 'futottam')).toEqual({
      value: 'Ma futottam',
      cursor: 11,
      truncated: false,
    });
  });

  it('before a word', () => {
    expect(insertDictation('reggel', 0, 0, 'Ma')).toEqual({
      value: 'Ma reggel',
      cursor: 2,
      truncated: false,
    });
  });

  it('between existing spaces: no double space', () => {
    expect(insertDictation('Ma  este', 3, 3, 'késő')).toEqual({
      value: 'Ma késő este',
      cursor: 7,
      truncated: false,
    });
  });

  it('selection replaced', () => {
    expect(insertDictation('Ma rossz nap', 3, 8, 'jó')).toEqual({
      value: 'Ma jó nap',
      cursor: 5,
      truncated: false,
    });
  });

  it('over the limit', () => {
    expect(insertDictation('abc', 3, 3, 'defgh', 6)).toEqual({
      value: 'abc de',
      cursor: 6,
      truncated: true,
    });
  });

  it('empty text: value unchanged', () => {
    expect(insertDictation('Ma', 2, 2, '')).toEqual({ value: 'Ma', cursor: 2, truncated: false });
  });

  it('trims whitespace around the text', () => {
    expect(insertDictation('Ma', 2, 2, '  futottam \n').value).toBe('Ma futottam');
  });

  it('clamps and orders the selection', () => {
    expect(insertDictation('Ma', 99, -5, 'jó').value).toBe('jó');
    expect(insertDictation('Ma', 99, 99, 'jó').value).toBe('Ma jó');
  });

  it('does not leave a trailing space when the cut lands after a space', () => {
    // 'abc ' + 'de fgh' cut at 7 would end in a space: drop it
    const r = insertDictation('abc', 3, 3, 'de fgh', 7);
    expect(r.value).toBe('abc de');
    expect(r.truncated).toBe(true);
  });

  it('nothing fits: value unchanged, truncated', () => {
    expect(insertDictation('abcdef', 6, 6, 'xyz', 6)).toEqual({
      value: 'abcdef',
      cursor: 6,
      truncated: true,
    });
    expect(insertDictation('abcdef', 6, 6, 'xyz', 7)).toEqual({
      value: 'abcdef',
      cursor: 6,
      truncated: true,
    });
  });
});
