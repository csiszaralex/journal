import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { expandsToSent, sha256Hex } from './hash';

describe('sha256Hex', () => {
  it('is the hex sha256 of the UTF-8 text', () => {
    expect(sha256Hex('árvíztűrő')).toBe(createHash('sha256').update('árvíztűrő', 'utf8').digest('hex'));
  });
});

describe('expandsToSent', () => {
  const sent = 'Day 1:\nA long enough entry text\nDraft: hi';
  const stored = 'Day 1:\n⟦ev:v1:text⟧\nDraft: hi';

  it('is true while the referenced text still expands to what was sent', () => {
    expect(expandsToSent(stored, sha256Hex(sent), () => 'A long enough entry text')).toBe(true);
  });

  it('is false once a referenced text has changed or is gone', () => {
    expect(expandsToSent(stored, sha256Hex(sent), () => 'A long enough entry text, edited')).toBe(false);
    expect(expandsToSent(stored, sha256Hex(sent), () => null)).toBe(false);
  });
});
