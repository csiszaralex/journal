import { describe, expect, it } from 'vitest';
import {
  focusAfterDelete,
  isDictationShortcut,
  questionShortcut,
  scoreKey,
  shortcutLabel,
  shouldRestoreFocus,
  withShortcut,
  type KeyLike,
} from './entry-keys';

const k = (key: string, mods: Partial<KeyLike> = {}): KeyLike => ({
  key,
  ctrlKey: false,
  shiftKey: false,
  altKey: false,
  metaKey: false,
  ...mods,
});

describe('questionShortcut', () => {
  it('maps the Ctrl keys, case-insensitively', () => {
    expect(questionShortcut(k('g', { ctrlKey: true }))).toBe('replace');
    expect(questionShortcut(k('G', { ctrlKey: true, shiftKey: true }))).toBe('regenerateAll');
    expect(questionShortcut(k('d', { ctrlKey: true }))).toBe('delete');
    expect(questionShortcut(k('e', { ctrlKey: true }))).toBe('edit');
  });
  it('ignores AltGr (Ctrl+Alt), Meta, Shift on the others, and Ctrl+R', () => {
    expect(questionShortcut(k('g', { ctrlKey: true, altKey: true }))).toBeNull();
    expect(questionShortcut(k('d', { metaKey: true }))).toBeNull();
    expect(questionShortcut(k('D', { ctrlKey: true, shiftKey: true }))).toBeNull();
    expect(questionShortcut(k('r', { ctrlKey: true }))).toBeNull();
    expect(questionShortcut(k('g'))).toBeNull();
  });
});

describe('isDictationShortcut', () => {
  it('is Ctrl+M only', () => {
    expect(isDictationShortcut(k('m', { ctrlKey: true }))).toBe(true);
    expect(isDictationShortcut(k('m', { ctrlKey: true, altKey: true }))).toBe(false);
    expect(isDictationShortcut(k('M', { ctrlKey: true, shiftKey: true }))).toBe(false);
  });
});

describe('withShortcut', () => {
  it('appends the keys', () => {
    expect(withShortcut('Csere', 'replace')).toBe('Csere (Ctrl+G)');
    expect(shortcutLabel('regenerateAll')).toBe('Ctrl+Shift+G');
  });
});

describe('scoreKey', () => {
  it('sets 1–5 and clears with 0, Backspace, Delete', () => {
    expect([1, 2, 3, 4, 5].map((n) => scoreKey(k(String(n))))).toEqual([1, 2, 3, 4, 5]);
    for (const key of ['0', 'Backspace', 'Delete']) expect(scoreKey(k(key))).toBe('clear');
    expect(scoreKey(k('6'))).toBeNull();
  });
  it('scoreKey ignores modified digits', () => {
    expect(scoreKey(k('1', { ctrlKey: true }))).toBeNull();
    expect(scoreKey(k('2', { altKey: true }))).toBeNull();
    expect(scoreKey(k('3', { metaKey: true }))).toBeNull();
  });
});

describe('focus rules', () => {
  it('restores focus from the body or a non-text element inside the block', () => {
    const body = { tagName: 'BODY' };
    const buttonInside = { tagName: 'BUTTON' };
    const answerInside = { tagName: 'TEXTAREA' };
    const editableInside = { tagName: 'DIV', isContentEditable: true };
    const mainFieldOutside = { tagName: 'TEXTAREA' };
    const buttonOutside = { tagName: 'BUTTON' };
    const inside = [buttonInside, answerInside, editableInside];
    const block = { contains: (node: unknown) => inside.includes(node as never) };
    expect(shouldRestoreFocus(null, block, body)).toBe(true);
    expect(shouldRestoreFocus(body, block, body)).toBe(true);
    expect(shouldRestoreFocus(buttonInside, block, body)).toBe(true);
    expect(shouldRestoreFocus(answerInside, block, body)).toBe(false);
    expect(shouldRestoreFocus(editableInside, block, body)).toBe(false);
    expect(shouldRestoreFocus(mainFieldOutside, block, body)).toBe(false);
    expect(shouldRestoreFocus(buttonOutside, block, body)).toBe(false);
    expect(shouldRestoreFocus(buttonInside, null, body)).toBe(false);
  });
  it('focusAfterDelete', () => {
    expect(focusAfterDelete(0, 2)).toEqual({ answer: 0 });
    expect(focusAfterDelete(2, 2)).toEqual({ answer: 1 });
    expect(focusAfterDelete(0, 0)).toBe('ask');
  });
});
