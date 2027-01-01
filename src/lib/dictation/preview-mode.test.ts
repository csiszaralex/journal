import { describe, expect, it } from 'vitest';
import { previewOn, type PreviewMode } from './config';

describe('previewOn', () => {
  it.each<[PreviewMode, boolean, boolean]>([
    ['always', false, true],
    ['always', true, true],
    ['computers', false, true],
    ['computers', true, false],
    ['never', false, false],
    ['never', true, false],
  ])('%s with a coarse pointer %s: %s', (mode, coarsePointer, on) => {
    expect(previewOn(mode, coarsePointer)).toBe(on);
  });
});
