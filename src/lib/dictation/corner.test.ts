import { describe, expect, it } from 'vitest';

import { boxHeight, lastLineBottom, runsUnderControls, type CornerBox } from './corner';

const box = (over: Partial<CornerBox>): CornerBox => ({
  textBottom: 30,
  paddingBottom: 8,
  minHeight: 0,
  maxHeight: Infinity,
  fixedHeight: null,
  ...over,
});

describe('lastLineBottom', () => {
  it('is the text bottom when the box sizes to its content', () => {
    expect(lastLineBottom(box({ textBottom: 100 }))).toBe(100);
  });

  it('is the text bottom when min-height leaves empty space under the text', () => {
    expect(lastLineBottom(box({ textBottom: 30, minHeight: 138 }))).toBe(30);
  });

  it('stops at the bottom padding when max-height makes the text overflow', () => {
    expect(lastLineBottom(box({ textBottom: 300, maxHeight: 200 }))).toBe(192);
  });

  it('follows a fixed height, overflowing or not', () => {
    expect(lastLineBottom(box({ textBottom: 300, fixedHeight: 120 }))).toBe(112);
    expect(lastLineBottom(box({ textBottom: 30, fixedHeight: 120 }))).toBe(30);
  });
});

describe('runsUnderControls', () => {
  const controls = { controlsLeft: 300, controlsTop: 100, gap: 4 };

  it('collides when the last line ends in the corner and reaches the controls', () => {
    expect(runsUnderControls({ ...controls, lineEnd: 310, lineBottom: 120 })).toBe(true);
  });

  it('counts the gap as part of the corner', () => {
    expect(runsUnderControls({ ...controls, lineEnd: 297, lineBottom: 120 })).toBe(true);
    expect(runsUnderControls({ ...controls, lineEnd: 296, lineBottom: 120 })).toBe(false);
  });

  it('does not collide when the line ends left of the controls', () => {
    expect(runsUnderControls({ ...controls, lineEnd: 120, lineBottom: 120 })).toBe(false);
  });

  it('does not collide when there is empty space under the text', () => {
    expect(runsUnderControls({ ...controls, lineEnd: 310, lineBottom: 100 })).toBe(false);
    expect(runsUnderControls({ ...controls, lineEnd: 310, lineBottom: 40 })).toBe(false);
  });
});

describe('boxHeight', () => {
  it('sizes to the content within min and max height', () => {
    expect(boxHeight(box({ textBottom: 30 }))).toBe(38);
    expect(boxHeight(box({ textBottom: 30, minHeight: 138 }))).toBe(138);
    expect(boxHeight(box({ textBottom: 300, maxHeight: 200 }))).toBe(200);
  });

  it('keeps a fixed height', () => {
    expect(boxHeight(box({ textBottom: 30, fixedHeight: 120 }))).toBe(120);
  });
});
