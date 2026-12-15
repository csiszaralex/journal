import { describe, expect, it } from 'vitest';
import {
  MIN_PLACEHOLDER_CHARS,
  compressPrompt,
  expandPrompt,
  parseRefToken,
  refToken,
  splitPrompt,
} from './placeholders';

const A = 'A'.repeat(20) + 'bcdefghij'.repeat(2) + 'z'.repeat(2);

describe('refToken', () => {
  it('builds the delimited token', () => {
    expect(refToken('ev', 'v1', 'text')).toBe('⟦ev:v1:text⟧');
    expect(refToken('pv', 'p2', 'qa.3.answer')).toBe('⟦pv:p2:qa.3.answer⟧');
    expect(refToken('ne', 'e1', 'text')).toBe('⟦ne:e1:text⟧');
    expect(parseRefToken(refToken('ne', 'e1', 'text'))).toEqual({ kind: 'ne', id: 'e1', field: 'text' });
  });
});

describe('compressPrompt', () => {
  it('replaces a referenced entry text and expands back exactly', () => {
    const token = refToken('ev', 'v1', 'text');
    const text = 'Day 1:\n' + A + '\nDraft: hello';
    const { stored, placeholders } = compressPrompt(text, [{ token, value: A }]);
    expect(A.length).toBe(40);
    expect(placeholders).toBe(true);
    expect(stored).toContain(token);
    expect(stored).not.toContain(A);
    expect(expandPrompt(stored, (t) => (t === token ? A : null))).toBe(text);
  });

  it('keeps a prompt that contains the delimiter raw', () => {
    const text = 'a ⟦ev:v1:text⟧ ' + A;
    expect(compressPrompt(text, [{ token: refToken('ev', 'v1', 'text'), value: A }])).toEqual({
      stored: text,
      placeholders: false,
    });
  });

  it('skips values shorter than MIN_PLACEHOLDER_CHARS', () => {
    const short = 'x'.repeat(MIN_PLACEHOLDER_CHARS - 1);
    const text = `before ${short} after`;
    expect(compressPrompt(text, [{ token: refToken('ev', 'v1', 'text'), value: short }])).toEqual({
      stored: text,
      placeholders: false,
    });
  });

  it('round-trips when two refs share the same value', () => {
    const t1 = refToken('ev', 'v1', 'text');
    const t2 = refToken('ev', 'v2', 'text');
    const text = `one ${A} two ${A}`;
    const { stored, placeholders } = compressPrompt(text, [
      { token: t1, value: A },
      { token: t2, value: A },
    ]);
    expect(placeholders).toBe(true);
    const map: Record<string, string> = { [t1]: A, [t2]: A };
    expect(expandPrompt(stored, (t) => map[t] ?? null)).toBe(text);
  });

  it('round-trips when one value contains another (longest first)', () => {
    const inner = 'I'.repeat(20);
    const outer = 'O'.repeat(5) + inner + 'O'.repeat(5);
    const ti = refToken('ev', 'v1', 'text');
    const to = refToken('ev', 'v2', 'text');
    const text = `${outer} and ${inner}`;
    const { stored } = compressPrompt(text, [
      { token: ti, value: inner },
      { token: to, value: outer },
    ]);
    expect(stored).toContain(to);
    const map: Record<string, string> = { [ti]: inner, [to]: outer };
    expect(expandPrompt(stored, (t) => map[t] ?? null)).toBe(text);
  });

  it('returns raw when a value never occurs', () => {
    const text = 'nothing here';
    expect(compressPrompt(text, [{ token: refToken('ev', 'v1', 'text'), value: A }])).toEqual({
      stored: text,
      placeholders: false,
    });
  });
});

describe('expandPrompt', () => {
  it('leaves an unresolved token in place on expand', () => {
    const stored = 'x ⟦ev:gone:text⟧ y';
    expect(expandPrompt(stored, () => null)).toBe(stored);
  });
});

describe('parseRefToken', () => {
  it('reads back what refToken builds', () => {
    expect(parseRefToken(refToken('ev', 'v1', 'qa.2.answer'))).toEqual({ kind: 'ev', id: 'v1', field: 'qa.2.answer' });
    expect(parseRefToken(refToken('pv', 'p1', 'bio'))).toEqual({ kind: 'pv', id: 'p1', field: 'bio' });
  });

  it('refuses anything else', () => {
    expect(parseRefToken('⟦xx:v1:text⟧')).toBeNull();
    expect(parseRefToken('⟦ev:v1⟧')).toBeNull();
    expect(parseRefToken('ev:v1:text')).toBeNull();
  });
});

describe('splitPrompt', () => {
  it('splits a stored prompt into its text and its tokens, in order', () => {
    const t1 = refToken('ev', 'v1', 'text');
    const t2 = refToken('pv', 'p1', 'bio');
    expect(splitPrompt(`Day 1:\n${t1}\nAbout me: ${t2}`)).toEqual([
      { text: 'Day 1:\n' },
      { token: t1 },
      { text: '\nAbout me: ' },
      { token: t2 },
    ]);
  });

  it('joins back to the stored text', () => {
    const stored = `${refToken('ev', 'v1', 'text')}${refToken('ev', 'v2', 'text')} tail`;
    const joined = splitPrompt(stored)
      .map((s) => ('token' in s ? s.token : s.text))
      .join('');
    expect(joined).toBe(stored);
  });
});
