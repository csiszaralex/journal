import { createId } from '@paralleldrive/cuid2';
import { and, count, desc, eq, gte, lt, sql } from 'drizzle-orm';
import type { AiFeature, AiProvider } from '@/lib/ai-log/features';
import { sha256Hex } from '@/lib/ai-log/hash';
import { parseRefToken } from '@/lib/ai-log/placeholders';
import { monthStartInAppTZ, shiftMonthISO } from '@/lib/date';
import type { AiNoteKind } from '@/lib/ai-notes-config';
import type { ProfileFactSnapshot, ProfileQaSnapshot } from '@/lib/profile-versions';
import { db } from '../client';
import { aiCalls, aiProfileNoteEvents, aiProfileNotes, aiSystemPrompts, entryQaPairs, entryVersions, profileVersions } from '../schema';

/** A call to record: the row without its id, and the system prompt as text
 *  (stored once in ai_system_prompts and referred to by its hash). */
export type NewAiCall = Omit<typeof aiCalls.$inferInsert, 'id' | 'system_hash'> & { system: string | null };

/** Writes the call and returns the id of its row. */
export function recordAiCall({ system, ...row }: NewAiCall): string {
  const id = createId();
  db.transaction((tx) => {
    let systemHash: string | null = null;
    if (system !== null) {
      systemHash = sha256Hex(system);
      tx.insert(aiSystemPrompts)
        .values({ hash: systemHash, text: system, created_at: Date.now() })
        .onConflictDoNothing()
        .run();
    }
    tx.insert(aiCalls)
      .values({ ...row, id, system_hash: systemHash })
      .run();
  });
  return id;
}

export type AiCallRow = typeof aiCalls.$inferSelect;

/** Which calls the page shows: a Budapest calendar month (yyyy-MM), and
 *  optionally one feature or one provider. */
export type AiCallFilter = { month: string; feature?: AiFeature; provider?: AiProvider };

function filterWhere({ month, feature, provider }: AiCallFilter) {
  return and(
    gte(aiCalls.started_at, monthStartInAppTZ(month)),
    lt(aiCalls.started_at, monthStartInAppTZ(shiftMonthISO(month, 1))),
    feature ? eq(aiCalls.feature, feature) : undefined,
    provider ? eq(aiCalls.provider, provider) : undefined,
  );
}

/**
 * One page of calls, newest first, and how many the filter matched. A page
 * past the end (an old link, a hand-edited URL) serves the last one, and
 * `page` says which page was served.
 */
export function listAiCalls(
  filter: AiCallFilter & { page: number; limit: number },
): { items: AiCallRow[]; total: number; page: number } {
  const where = filterWhere(filter);
  const total = db.select({ total: count() }).from(aiCalls).where(where).get()?.total ?? 0;
  // Clamped before the query: an offset from a huge page number overflows
  // SQLite's integer.
  const page = Math.min(Math.max(1, filter.page), Math.max(1, Math.ceil(total / filter.limit)));
  const items = db
    .select()
    .from(aiCalls)
    .where(where)
    // rowid breaks ties: calls started in the same millisecond keep the order
    // they were written in.
    .orderBy(desc(aiCalls.started_at), desc(sql`rowid`))
    .limit(filter.limit)
    .offset((page - 1) * filter.limit)
    .all();
  return { items, total, page };
}

export type AiCallSummary = {
  provider: AiProvider;
  calls: number;
  costUsd: number;
  credits: number;
  /** Calls without a cost (a Claude call that threw, an unpriced model, a
   *  failed transcription or one without its length): not in costUsd or
   *  credits, and not zero either. */
  unknownCost: number;
};

/** Calls, cost and credits per provider for a filter. */
export function summarizeAiCalls(filter: AiCallFilter): AiCallSummary[] {
  return db
    .select({
      provider: aiCalls.provider,
      calls: count(),
      costUsd: sql<number>`coalesce(sum(${aiCalls.cost_usd}), 0)`,
      credits: sql<number>`coalesce(sum(${aiCalls.credits}), 0)`,
      unknownCost: sql<number>`sum(case when ${aiCalls.cost_usd} is null then 1 else 0 end)`,
    })
    .from(aiCalls)
    .where(filterWhere(filter))
    .groupBy(aiCalls.provider)
    .orderBy(aiCalls.provider)
    .all();
}

/** A system prompt's text by its sha256, or null when none is stored. */
export function getSystemPrompt(hash: string): string | null {
  return db.select({ text: aiSystemPrompts.text }).from(aiSystemPrompts).where(eq(aiSystemPrompts.hash, hash)).get()?.text ?? null;
}

/** Where an expanded passage came from: a day's entry version, a profile
 *  version or an AI note (its kind, and when the event wrote that text). */
export type PromptSource =
  | { kind: 'entry'; day: string; version: number }
  | { kind: 'profile'; version: number }
  | { kind: 'note'; noteKind: AiNoteKind; at: number };

const QA_FIELD = /^qa\.(\d+)\.(answer|question)$/;
const FACT_FIELD = /^facts\.(\d+)$/;

/**
 * The stored text a placeholder token stands for, with its source, or null
 * when the token names nothing that exists. A `qa.<position>.*` field reads
 * the entry pair stored at that position of the version; for a profile
 * version it reads the first snapshot item with that position, which is the
 * one compressPrompt replaced when the same token came up twice. The bio and
 * a fact are trimmed because the prompts render them trimmed (see
 * `renderOwnProfile`); the trim is repeated here, not imported, as a query
 * module must not depend on the prompts. A
 * `facts.<position>` field reads the user's own fact at that position of a
 * profile version. A `ne` token (field `text`) reads the text an AI note
 * event wrote.
 */
export function resolvePromptRef(token: string): { text: string; source: PromptSource } | null {
  const ref = parseRefToken(token);
  if (!ref) return null;
  const qa = QA_FIELD.exec(ref.field);

  if (ref.kind === 'ne') {
    if (ref.field !== 'text') return null;
    const event = db
      .select({ text: aiProfileNoteEvents.text, at: aiProfileNoteEvents.at, noteId: aiProfileNoteEvents.note_id })
      .from(aiProfileNoteEvents)
      .where(eq(aiProfileNoteEvents.id, ref.id))
      .get();
    if (!event) return null;
    const note = db.select({ kind: aiProfileNotes.kind }).from(aiProfileNotes).where(eq(aiProfileNotes.id, event.noteId)).get();
    if (!note) return null;
    return { text: event.text, source: { kind: 'note', noteKind: note.kind, at: event.at } };
  }

  if (ref.kind === 'ev') {
    const version = db
      .select({ text: entryVersions.text, day: entryVersions.entry_date, number: entryVersions.version_number })
      .from(entryVersions)
      .where(eq(entryVersions.id, ref.id))
      .get();
    if (!version) return null;
    const source = { kind: 'entry', day: version.day, version: version.number } as const;
    if (ref.field === 'text') return { text: version.text, source };
    if (!qa) return null;
    const pair = db
      .select({ question: entryQaPairs.question, answer: entryQaPairs.answer })
      .from(entryQaPairs)
      .where(and(eq(entryQaPairs.entry_version_id, ref.id), eq(entryQaPairs.position, Number(qa[1]))))
      .get();
    return pair ? { text: pair[qa[2] as 'answer' | 'question'], source } : null;
  }

  const version = db.select().from(profileVersions).where(eq(profileVersions.id, ref.id)).get();
  if (!version) return null;
  const source = { kind: 'profile', version: version.version_number } as const;
  if (ref.field === 'bio') return { text: version.bio.trim(), source };
  const fact = FACT_FIELD.exec(ref.field);
  if (fact) {
    const facts = JSON.parse(version.facts) as ProfileFactSnapshot[];
    const text = facts.find((f) => f.position === Number(fact[1]))?.text;
    return text == null ? null : { text: text.trim(), source };
  }
  if (!qa) return null;
  const items = JSON.parse(version.qa) as ProfileQaSnapshot[];
  const item = items.find((q) => q.position === Number(qa[1]));
  const text = item?.[qa[2] as 'answer' | 'question'];
  return text == null ? null : { text, source };
}

/** The stored text a placeholder token stands for, or null (see resolvePromptRef). */
export function resolvePromptToken(token: string): string | null {
  return resolvePromptRef(token)?.text ?? null;
}
