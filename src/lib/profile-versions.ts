import { PROFILE_VERSION_WINDOW_MS } from './profile-config';

/** One profile question as a version stores it. */
export type ProfileQaSnapshot = { position: number; question: string; answer: string | null };

/** The whole profile at one moment: the bio and every question with its answer. */
export type ProfileSnapshot = { bio: string; qa: ProfileQaSnapshot[] };

/** A stored profile version (a row of profile_versions with its Q&A parsed). */
export type ProfileVersion = ProfileSnapshot & {
  id: string;
  version_number: number;
  created_at: number;
  updated_at: number;
  /** When an AI call first used this version; once set, it never changes again. */
  locked_at: number | null;
};

type LatestVersion = ProfileSnapshot & { updated_at: number; locked_at: number | null };

/** The content of a snapshot in a form two snapshots can be compared by, Q&A ordered by position. */
export function snapshotKey(snapshot: ProfileSnapshot): string {
  const qa = [...snapshot.qa]
    .sort((a, b) => a.position - b.position)
    .map(({ position, question, answer }) => ({ position, question, answer }));
  return JSON.stringify({ bio: snapshot.bio, qa });
}

/**
 * What a profile write does to the versions, given the latest version (null
 * when there is none) and the profile after the write:
 * - 'skip' when nothing changed, or when the profile is empty and has never had a version;
 * - 'update' when the latest version is unlocked and was last modified less
 *   than PROFILE_VERSION_WINDOW_MS ago;
 * - 'insert' otherwise.
 */
export function decideSnapshot(
  latest: LatestVersion | null,
  next: ProfileSnapshot,
  now: number,
): 'skip' | 'update' | 'insert' {
  if (latest === null) {
    return next.bio === '' && next.qa.length === 0 ? 'skip' : 'insert';
  }
  if (snapshotKey(latest) === snapshotKey(next)) return 'skip';
  if (latest.locked_at === null && now - latest.updated_at < PROFILE_VERSION_WINDOW_MS) return 'update';
  return 'insert';
}
