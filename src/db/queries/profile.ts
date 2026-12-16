import { createId } from '@paralleldrive/cuid2';
import { and, asc, desc, eq, isNull, max } from 'drizzle-orm';
import { db, type DB, type Tx } from '../client';
import { appSettings, profileVersions, userProfileFacts, userProfileQa } from '../schema';
import {
  decideSnapshot,
  type ProfileFactSnapshot,
  type ProfileQaSnapshot,
  type ProfileSnapshot,
  type ProfileVersion,
} from '@/lib/profile-versions';

const PROFILE_BIO_KEY = 'user_profile_bio';

function readProfileBio(tx: Tx | DB): string {
  const row = tx.select().from(appSettings).where(eq(appSettings.key, PROFILE_BIO_KEY)).get();
  return row?.value ?? '';
}

export function getProfileBio(): string {
  return readProfileBio(db);
}

function toProfileVersion(row: typeof profileVersions.$inferSelect): ProfileVersion {
  return {
    ...row,
    qa: JSON.parse(row.qa) as ProfileQaSnapshot[],
    facts: JSON.parse(row.facts) as ProfileFactSnapshot[],
  };
}

function latestVersionRow(tx: Tx | DB) {
  return tx.select().from(profileVersions).orderBy(desc(profileVersions.version_number)).limit(1).get();
}

/**
 * Records the profile as it stands inside `tx` (after its write) as a version:
 * updates the latest one or adds one, as decideSnapshot says. Runs in the
 * write's transaction, so a write never lands without its snapshot.
 */
function snapshotProfile(tx: Tx, now: number): void {
  const next: ProfileSnapshot = {
    bio: readProfileBio(tx),
    qa: tx
      .select({
        position: userProfileQa.position,
        question: userProfileQa.question,
        answer: userProfileQa.answer,
      })
      .from(userProfileQa)
      .orderBy(asc(userProfileQa.position))
      .all(),
    facts: tx
      .select({ position: userProfileFacts.position, text: userProfileFacts.text })
      .from(userProfileFacts)
      .orderBy(asc(userProfileFacts.position))
      .all(),
  };
  const latestRow = latestVersionRow(tx);
  const latest = latestRow ? toProfileVersion(latestRow) : null;
  const decision = decideSnapshot(latest, next, now);
  if (decision === 'skip') return;
  const content = { bio: next.bio, qa: JSON.stringify(next.qa), facts: JSON.stringify(next.facts) };
  if (decision === 'update' && latest) {
    tx.update(profileVersions)
      .set({ ...content, updated_at: now })
      .where(eq(profileVersions.id, latest.id))
      .run();
    return;
  }
  tx.insert(profileVersions)
    .values({
      id: createId(),
      version_number: (latest?.version_number ?? 0) + 1,
      ...content,
      created_at: now,
      updated_at: now,
      locked_at: null,
    })
    .run();
}

export function setProfileBio(rawBio: string): void {
  // Stored trimmed: the prompts render the trimmed bio, so what is stored and
  // what the AI log shows for a bio placeholder are the same text.
  const bio = rawBio.trim();
  db.transaction((tx) => {
    tx.insert(appSettings)
      .values({ key: PROFILE_BIO_KEY, value: bio })
      .onConflictDoUpdate({ target: appSettings.key, set: { value: bio } })
      .run();
    snapshotProfile(tx, Date.now());
  });
}

export type ProfileQaItem = {
  id: number;
  question: string;
  answer: string | null;
  position: number;
  created_at: number;
};

export function listProfileQa(): ProfileQaItem[] {
  return db.select().from(userProfileQa).orderBy(asc(userProfileQa.position)).all();
}

export function insertProfileQaItems(questions: string[]): void {
  if (questions.length === 0) return;
  db.transaction((tx) => {
    const maxRow = tx
      .select({ maxPos: max(userProfileQa.position) })
      .from(userProfileQa)
      .get();
    const startPos = (maxRow?.maxPos ?? -1) + 1;
    const now = Date.now();
    tx.insert(userProfileQa)
      .values(
        questions.map((q, i) => ({
          question: q,
          answer: null,
          position: startPos + i,
          created_at: now,
        })),
      )
      .run();
    snapshotProfile(tx, now);
  });
}

export function updateProfileQaAnswer(id: number, answer: string): void {
  db.transaction((tx) => {
    // A cleared answer is stored as unanswered (null), not '', so it compares
    // equal to an item that was never answered.
    tx.update(userProfileQa)
      .set({ answer: answer === '' ? null : answer })
      .where(eq(userProfileQa.id, id))
      .run();
    snapshotProfile(tx, Date.now());
  });
}

export function deleteProfileQaItem(id: number): void {
  db.transaction((tx) => {
    tx.delete(userProfileQa).where(eq(userProfileQa.id, id)).run();
    snapshotProfile(tx, Date.now());
  });
}

export type ProfileFact = typeof userProfileFacts.$inferSelect;

/** Thrown for a fact that is empty once trimmed; the profile actions map it to
 *  the localized message. */
export class EmptyProfileFactError extends Error {
  override name = 'EmptyProfileFactError';
  constructor() {
    super('A profile fact cannot be empty');
  }
}

/** The stored form of a fact: trimmed, and never empty (the one home of this
 *  rule). */
function cleanFactText(text: string): string {
  const trimmed = text.trim();
  if (trimmed === '') throw new EmptyProfileFactError();
  return trimmed;
}

export function listProfileFacts(): ProfileFact[] {
  return db.select().from(userProfileFacts).orderBy(asc(userProfileFacts.position)).all();
}

/**
 * Appends a fact after the existing ones and returns it. The text is stored
 * trimmed; empty (or blank) text throws.
 */
export function addProfileFact(text: string, now: number = Date.now()): ProfileFact {
  const clean = cleanFactText(text);
  return db.transaction((tx) => {
    const maxRow = tx
      .select({ maxPos: max(userProfileFacts.position) })
      .from(userProfileFacts)
      .get();
    const fact = tx
      .insert(userProfileFacts)
      .values({ position: (maxRow?.maxPos ?? -1) + 1, text: clean, created_at: now, updated_at: now })
      .returning()
      .get();
    snapshotProfile(tx, now);
    return fact;
  });
}

/** Replaces a fact's text, stored trimmed; empty (or blank) text throws. */
export function updateProfileFact(id: number, text: string, now: number = Date.now()): void {
  const clean = cleanFactText(text);
  db.transaction((tx) => {
    tx.update(userProfileFacts).set({ text: clean, updated_at: now }).where(eq(userProfileFacts.id, id)).run();
    snapshotProfile(tx, now);
  });
}

export function deleteProfileFact(id: number, now: number = Date.now()): void {
  db.transaction((tx) => {
    tx.delete(userProfileFacts).where(eq(userProfileFacts.id, id)).run();
    snapshotProfile(tx, now);
  });
}

/**
 * Locks the latest profile version (an AI call is about to send it), so no
 * later write changes it, and returns it. The profile is snapshotted first, so
 * the locked version is what the tables hold even if they were changed behind
 * the version history (a manual edit, a rollback). A version already locked
 * keeps its first lock time. Returns null when the profile has no version;
 * a profile that never had content gets none.
 */
export function lockCurrentProfileVersion(now: number = Date.now()): ProfileVersion | null {
  return db.transaction((tx) => {
    snapshotProfile(tx, now);
    const row = latestVersionRow(tx);
    if (!row) return null;
    if (row.locked_at !== null) return toProfileVersion(row);
    tx.update(profileVersions)
      .set({ locked_at: now })
      .where(and(eq(profileVersions.id, row.id), isNull(profileVersions.locked_at)))
      .run();
    return toProfileVersion({ ...row, locked_at: now });
  });
}

/** Every profile version, newest first. */
export function listProfileVersions(): ProfileVersion[] {
  return db.select().from(profileVersions).orderBy(desc(profileVersions.version_number)).all().map(toProfileVersion);
}
