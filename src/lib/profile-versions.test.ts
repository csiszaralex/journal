import { describe, expect, it } from 'vitest';
import { PROFILE_VERSION_WINDOW_MS } from './profile-config';
import { decideSnapshot, type ProfileSnapshot } from './profile-versions';

const T = 1_800_000_000_000;
const empty: ProfileSnapshot = { bio: '', qa: [] };
const content: ProfileSnapshot = {
  bio: 'a',
  qa: [
    { position: 0, question: 'q0', answer: null },
    { position: 1, question: 'q1', answer: 'x' },
  ],
};
const changed: ProfileSnapshot = { ...content, bio: 'b' };

function latest(snapshot: ProfileSnapshot, updated_at: number, locked_at: number | null = null) {
  return { ...snapshot, updated_at, locked_at };
}

describe('decideSnapshot', () => {
  it('skips an empty profile while no version exists', () => {
    expect(decideSnapshot(null, empty, T)).toBe('skip');
  });

  it('inserts the first version once the profile has content', () => {
    expect(decideSnapshot(null, { bio: 'x', qa: [] }, T)).toBe('insert');
    expect(decideSnapshot(null, { bio: '', qa: [{ position: 0, question: 'q', answer: null }] }, T)).toBe('insert');
  });

  it('skips the same content, even when the latest is locked or old', () => {
    expect(decideSnapshot(latest(content, T), content, T)).toBe('skip');
    expect(decideSnapshot(latest(content, T, T), content, T)).toBe('skip');
    expect(decideSnapshot(latest(content, T), content, T + 10 * PROFILE_VERSION_WINDOW_MS)).toBe('skip');
  });

  it('compares Q&A by position, not by array order', () => {
    const reversed = { ...content, qa: [...content.qa].reverse() };
    expect(decideSnapshot(latest(content, T), reversed, T)).toBe('skip');
  });

  it('updates an unlocked latest version inside the window', () => {
    expect(decideSnapshot(latest(content, T), changed, T + PROFILE_VERSION_WINDOW_MS - 1)).toBe('update');
  });

  it('inserts once the window has passed', () => {
    expect(decideSnapshot(latest(content, T), changed, T + PROFILE_VERSION_WINDOW_MS)).toBe('insert');
  });

  it('inserts after a locked version, whatever its age', () => {
    expect(decideSnapshot(latest(content, T, T), changed, T)).toBe('insert');
  });

  it('records emptying the profile once a version exists', () => {
    expect(decideSnapshot(latest(content, T), empty, T + 1)).toBe('update');
    expect(decideSnapshot(latest(content, T, T), empty, T + 1)).toBe('insert');
  });
});
