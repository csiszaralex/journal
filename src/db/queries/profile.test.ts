import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { sql } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from '@/db/client';
import { appSettings, profileVersions, userProfileFacts, userProfileQa } from '@/db/schema';
import { PROFILE_VERSION_WINDOW_MS } from '@/lib/profile-config';
import {
  addProfileFact,
  deleteProfileFact,
  deleteProfileQaItem,
  getProfileBio,
  insertProfileQaItems,
  listProfileFacts,
  listProfileQa,
  listProfileVersions,
  lockCurrentProfileVersion,
  setProfileBio,
  updateProfileFact,
  updateProfileQaAnswer,
} from './profile';

// When set, createId returns it instead of a fresh id: lets a test collide with
// an existing profile_versions id to make a snapshot insert fail.
let forcedId: string | null = null;
vi.mock('@paralleldrive/cuid2', async (importOriginal) => {
  const original = await importOriginal<typeof import('@paralleldrive/cuid2')>();
  return { ...original, createId: () => forcedId ?? original.createId() };
});

const T0 = new Date('2026-12-13T10:00:00Z').getTime();

// Read at import, right after src/db/client.ts migrated this file's fresh,
// empty database, and before beforeEach clears the table.
const versionsAfterMigration = db.select().from(profileVersions).all();

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(T0);
  db.delete(profileVersions).run();
  db.delete(userProfileQa).run();
  db.delete(userProfileFacts).run();
  db.delete(appSettings).run();
});

afterEach(() => {
  vi.useRealTimers();
  forcedId = null;
});

function runSeed() {
  const drizzleDir = join(process.cwd(), 'drizzle');
  const file = readdirSync(drizzleDir).find((name) => name.endsWith('_seed_profile_versions.sql'));
  expect(file).toBeDefined();
  db.run(sql.raw(readFileSync(join(drizzleDir, file!), 'utf8')));
}

describe('profile versions', () => {
  it('migration on an empty profile adds no version', () => {
    expect(versionsAfterMigration).toEqual([]);
  });

  it('lock with no version returns null', () => {
    expect(lockCurrentProfileVersion()).toBeNull();
    expect(listProfileVersions()).toEqual([]);
  });

  it('an empty write while no version exists adds none', () => {
    setProfileBio('');
    expect(listProfileVersions()).toEqual([]);
  });

  it('first write creates version 1', () => {
    setProfileBio('a');
    const versions = listProfileVersions();
    expect(versions).toHaveLength(1);
    expect(versions[0]).toMatchObject({
      version_number: 1,
      bio: 'a',
      qa: [],
      created_at: T0,
      updated_at: T0,
      locked_at: null,
    });
  });

  it('coalesces writes within the window', () => {
    setProfileBio('a');
    vi.setSystemTime(T0 + 1_000);
    insertProfileQaItems(['q']);
    const [item] = listProfileQa();
    vi.setSystemTime(T0 + 5_000);
    updateProfileQaAnswer(item.id, 'x');

    let versions = listProfileVersions();
    expect(versions).toHaveLength(1);
    expect(versions[0]).toMatchObject({
      version_number: 1,
      bio: 'a',
      qa: [{ position: 0, question: 'q', answer: 'x' }],
      created_at: T0,
      updated_at: T0 + 5_000,
    });

    // The window slides from the last modification.
    vi.setSystemTime(T0 + 5_000 + PROFILE_VERSION_WINDOW_MS);
    setProfileBio('b');
    versions = listProfileVersions();
    expect(versions.map((v) => v.version_number)).toEqual([2, 1]);
    expect(versions[0].bio).toBe('b');
    expect(versions[1].bio).toBe('a');
  });

  it('same content writes nothing', () => {
    setProfileBio('a');
    vi.setSystemTime(T0 + 1_000);
    setProfileBio('a');
    const versions = listProfileVersions();
    expect(versions).toHaveLength(1);
    expect(versions[0].updated_at).toBe(T0);
  });

  it('a locked version is never changed', () => {
    setProfileBio('a');
    const locked = lockCurrentProfileVersion(T0 + 1);
    expect(locked).toMatchObject({ version_number: 1, bio: 'a', qa: [], locked_at: T0 + 1 });

    setProfileBio('b');
    let versions = listProfileVersions();
    expect(versions).toHaveLength(2);
    expect(versions[1]).toMatchObject({ version_number: 1, bio: 'a', locked_at: T0 + 1, updated_at: T0 });
    expect(versions[0]).toMatchObject({ version_number: 2, bio: 'b', locked_at: null });

    // Locking an already locked version keeps its first lock time.
    expect(lockCurrentProfileVersion(T0 + 2)).toMatchObject({ version_number: 2, bio: 'b', locked_at: T0 + 2 });
    expect(lockCurrentProfileVersion(T0 + 3)).toMatchObject({ version_number: 2, locked_at: T0 + 2 });
    versions = listProfileVersions();
    expect(versions[0].locked_at).toBe(T0 + 2);
    expect(versions[1].locked_at).toBe(T0 + 1);
  });

  it('delete is snapshotted', () => {
    insertProfileQaItems(['q0', 'q1', 'q2']);
    const [, middle] = listProfileQa();
    deleteProfileQaItem(middle.id);
    const [latest] = listProfileVersions();
    expect(latest.qa).toEqual([
      { position: 0, question: 'q0', answer: null },
      { position: 2, question: 'q2', answer: null },
    ]);
  });

  it('a fact added is snapshotted and locked into the version', () => {
    const first = addProfileFact('Has two cats');
    const second = addProfileFact('Runs on Sundays');
    expect(listProfileFacts().map((f) => f.text)).toEqual(['Has two cats', 'Runs on Sundays']);
    expect(second.position).toBe(first.position + 1);

    const locked = lockCurrentProfileVersion();
    expect(locked?.facts).toEqual([
      { position: 0, text: 'Has two cats' },
      { position: 1, text: 'Runs on Sundays' },
    ]);
  });

  it('updating and deleting a fact are snapshotted', () => {
    const a = addProfileFact('one');
    const b = addProfileFact('two');
    updateProfileFact(a.id, 'uno');
    expect(listProfileVersions()[0].facts).toEqual([
      { position: 0, text: 'uno' },
      { position: 1, text: 'two' },
    ]);
    lockCurrentProfileVersion();
    deleteProfileFact(a.id);
    const versions = listProfileVersions();
    expect(versions).toHaveLength(2);
    expect(versions[0].facts).toEqual([{ position: 1, text: 'two' }]);
    expect(versions[1].facts).toHaveLength(2);
    // A new fact goes after the highest position, not into the gap.
    expect(addProfileFact('three').position).toBe(b.position + 1);
  });

  it('stores facts trimmed and refuses empty text', () => {
    const fact = addProfileFact('  padded  ');
    expect(fact.text).toBe('padded');
    updateProfileFact(fact.id, '  other ');
    expect(listProfileFacts()[0].text).toBe('other');
    expect(() => addProfileFact('   ')).toThrow();
    expect(() => updateProfileFact(fact.id, '')).toThrow();
    expect(listProfileFacts()).toHaveLength(1);
  });

  it('a version row stored before facts existed reads as no facts', () => {
    db.insert(profileVersions)
      .values({ id: 'old', version_number: 1, bio: 'x', qa: '[]', created_at: 1, updated_at: 1, locked_at: null })
      .run();
    expect(listProfileVersions()[0].facts).toEqual([]);
  });

  it('emptying after a version is recorded', () => {
    setProfileBio('a');
    lockCurrentProfileVersion();
    setProfileBio('');
    const versions = listProfileVersions();
    expect(versions).toHaveLength(2);
    expect(versions[0]).toMatchObject({ version_number: 2, bio: '', qa: [] });
  });

  it('the migration seeds v1', () => {
    db.insert(appSettings).values({ key: 'user_profile_bio', value: 'bio text' }).run();
    // Inserted out of order: the seed must order by position.
    db.insert(userProfileQa)
      .values([
        { position: 1, question: 'second', answer: null, created_at: T0 },
        { position: 0, question: 'first', answer: 'yes', created_at: T0 },
      ])
      .run();
    runSeed();

    const versions = listProfileVersions();
    expect(versions).toHaveLength(1);
    expect(versions[0]).toMatchObject({
      id: 'pv-initial',
      version_number: 1,
      bio: 'bio text',
      qa: [
        { position: 0, question: 'first', answer: 'yes' },
        { position: 1, question: 'second', answer: null },
      ],
      locked_at: null,
    });
    expect(versions[0].created_at).toBe(versions[0].updated_at);
    expect(Number.isInteger(versions[0].created_at)).toBe(true);
  });

  it('the migration seeds nothing for an empty profile', () => {
    db.insert(appSettings).values({ key: 'user_profile_bio', value: '' }).run();
    runSeed();
    expect(listProfileVersions()).toEqual([]);
  });

  it('the migration seeds v1 from a bio alone', () => {
    db.insert(appSettings).values({ key: 'user_profile_bio', value: 'only bio' }).run();
    runSeed();
    const versions = listProfileVersions();
    expect(versions).toHaveLength(1);
    expect(versions[0]).toMatchObject({ id: 'pv-initial', version_number: 1, bio: 'only bio', qa: [] });
  });

  it('the migration seeds v1 from Q&A alone', () => {
    db.insert(userProfileQa).values({ position: 0, question: 'q', answer: 'a', created_at: T0 }).run();
    runSeed();
    const versions = listProfileVersions();
    expect(versions).toHaveLength(1);
    expect(versions[0]).toMatchObject({
      id: 'pv-initial',
      version_number: 1,
      bio: '',
      qa: [{ position: 0, question: 'q', answer: 'a' }],
    });
  });

  it('an identical write right after the seed leaves exactly one version', () => {
    db.insert(appSettings).values({ key: 'user_profile_bio', value: 'bio text' }).run();
    runSeed();
    const [seeded] = listProfileVersions();
    setProfileBio('bio text');
    expect(listProfileVersions()).toEqual([seeded]);
  });

  it('clearing an answer on an unlocked profile with an unanswered item changes nothing', () => {
    insertProfileQaItems(['q']);
    const before = listProfileVersions();
    const [item] = listProfileQa();
    vi.setSystemTime(T0 + 1_000);
    updateProfileQaAnswer(item.id, '');
    expect(listProfileQa()[0].answer).toBeNull();
    expect(listProfileVersions()).toEqual(before);
  });

  it('typing then clearing an answer after a lock stores null; the version the typing made stays', () => {
    insertProfileQaItems(['q']);
    lockCurrentProfileVersion(T0 + 1);
    const [item] = listProfileQa();
    updateProfileQaAnswer(item.id, 'x');
    updateProfileQaAnswer(item.id, '');

    expect(listProfileQa()[0].answer).toBeNull();
    // 'x' was a real change after the lock, so v2 exists; clearing it coalesces
    // into v2, which ends up with the same content as the locked v1.
    const versions = listProfileVersions();
    expect(versions.map((v) => v.version_number)).toEqual([2, 1]);
    expect(versions[0].qa).toEqual([{ position: 0, question: 'q', answer: null }]);
    expect(versions[1].qa).toEqual(versions[0].qa);
  });

  it('lock re-snapshots a bio written behind the version history', () => {
    setProfileBio('old');
    db.insert(appSettings)
      .values({ key: 'user_profile_bio', value: 'edited by hand' })
      .onConflictDoUpdate({ target: appSettings.key, set: { value: 'edited by hand' } })
      .run();
    const locked = lockCurrentProfileVersion(T0 + 1);
    expect(locked).toMatchObject({ bio: 'edited by hand', locked_at: T0 + 1 });
    expect(listProfileVersions()).toHaveLength(1);
  });

  it('lock on an empty database returns null and creates no row', () => {
    expect(lockCurrentProfileVersion()).toBeNull();
    expect(db.select().from(profileVersions).all()).toEqual([]);
  });

  it('a failing snapshot fails the write: the bio row stays as it was', () => {
    setProfileBio('before');
    lockCurrentProfileVersion(T0 + 1);
    const [existing] = listProfileVersions();
    forcedId = existing.id;
    expect(() => setProfileBio('after')).toThrow();
    expect(getProfileBio()).toBe('before');
    expect(listProfileVersions()).toEqual([existing]);
  });
});
