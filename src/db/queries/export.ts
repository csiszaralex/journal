import { asc, eq, sql } from "drizzle-orm";
import { db } from "../client";
import {
  appSettings,
  entries,
  entryTemplates,
  entryVersions,
  intentions,
  intentionCategoryColors,
  pushSubscriptions,
  aiCalls,
  aiProfileNoteEvents,
  aiProfileNotes,
  auditLog,
  profileVersions,
  userProfileFacts,
  userProfileQa,
} from "../schema";
import type { ProfileFactSnapshot, ProfileQaSnapshot } from "@/lib/profile-versions";
import { listEmotionsByUsage } from "./emotions";
import { getEntryEmotions, getEntryQAPairs, getEntryTags } from "./entries";
import { listTagsByUsage } from "./tags";

export function getAllEntriesForExport() {
  const allEntries = db
    .select({
      id: entries.id,
      created_at: entries.created_at,
      deleted_at: entries.deleted_at,
      current_version_id: entries.current_version_id,
    })
    .from(entries)
    .orderBy(asc(entries.created_at))
    .all();

  return allEntries.map((entry) => {
    const versions = db
      .select()
      .from(entryVersions)
      .where(eq(entryVersions.entry_id, entry.id))
      .orderBy(asc(entryVersions.version_number))
      .all();

    return {
      ...entry,
      versions: versions.map((v) => {
        // The answers the user wrote to the AI's questions are their words as
        // much as the entry text, and they are versioned alongside it.
        return {
          ...v,
          tags: getEntryTags(v.id),
          emotions: getEntryEmotions(v.id),
          qa_pairs: getEntryQAPairs(v.id),
        };
      }),
    };
  });
}

// Both return the full row shape plus a live-computed `usage_count` (there is
// no stored counter), ordered by usage desc, then name asc.
export function getAllTagsForExport() {
  return listTagsByUsage();
}

export function getAllEmotionsForExport() {
  return listEmotionsByUsage();
}

export function getPushSubscriptionsForExport() {
  return db
    .select({
      id: pushSubscriptions.id,
      endpoint: pushSubscriptions.endpoint,
      device_label: pushSubscriptions.device_label,
      user_agent: pushSubscriptions.user_agent,
      timezone: pushSubscriptions.timezone,
      notify_hour: pushSubscriptions.notify_hour,
      notify_minute: pushSubscriptions.notify_minute,
      notify_hour_weekend: pushSubscriptions.notify_hour_weekend,
      notify_minute_weekend: pushSubscriptions.notify_minute_weekend,
      enabled: pushSubscriptions.enabled,
      created_at: pushSubscriptions.created_at,
      last_seen_at: pushSubscriptions.last_seen_at,
    })
    .from(pushSubscriptions)
    .all();
}

export function getAuditLogForExport() {
  return db
    .select()
    .from(auditLog)
    .orderBy(asc(auditLog.created_at))
    .all();
}

export function getTemplatesForExport() {
  return db
    .select()
    .from(entryTemplates)
    .orderBy(asc(entryTemplates.created_at))
    .all();
}

/** Including soft-deleted ones: a backup keeps what the app is only hiding. */
export function getIntentionsForExport() {
  return db
    .select()
    .from(intentions)
    .orderBy(asc(intentions.created_at))
    .all();
}

export function getIntentionCategoryColorsForExport() {
  return db
    .select()
    .from(intentionCategoryColors)
    .orderBy(asc(intentionCategoryColors.name))
    .all();
}

export function getProfileQaForExport() {
  return db
    .select()
    .from(userProfileQa)
    .orderBy(asc(userProfileQa.position))
    .all();
}

export function getProfileFactsForExport() {
  return db
    .select()
    .from(userProfileFacts)
    .orderBy(asc(userProfileFacts.position))
    .all();
}

/** Every version, oldest first, with `qa` and `facts` as arrays rather than the stored JSON text. */
export function getProfileVersionsForExport() {
  return db
    .select()
    .from(profileVersions)
    .orderBy(asc(profileVersions.version_number))
    .all()
    .map((row) => ({
      ...row,
      qa: JSON.parse(row.qa) as ProfileQaSnapshot[],
      facts: JSON.parse(row.facts) as ProfileFactSnapshot[],
    }));
}

/**
 * The whole key/value table, dumped as-is — it holds the AI history size, the
 * summary gap threshold, the locale and the profile bio. Exported verbatim
 * rather than as named fields so a key added later is in the backup
 * without anyone having to remember to add it here.
 */
export function getSettingsForExport() {
  return db.select().from(appSettings).orderBy(asc(appSettings.key)).all();
}

/**
 * Every call oldest first, the numbers only: no prompt or reply text, no
 * `meta` and no `system_hash` (the prompt it points to is text).
 */
export function getAiCallsForExport() {
  return db
    .select({
      started_at: aiCalls.started_at,
      duration_ms: aiCalls.duration_ms,
      provider: aiCalls.provider,
      model: aiCalls.model,
      feature: aiCalls.feature,
      outcome: aiCalls.outcome,
      input_tokens: aiCalls.input_tokens,
      output_tokens: aiCalls.output_tokens,
      cache_read_tokens: aiCalls.cache_read_tokens,
      cache_write_tokens: aiCalls.cache_write_tokens,
      thinking_tokens: aiCalls.thinking_tokens,
      audio_ms: aiCalls.audio_ms,
      cost_usd: aiCalls.cost_usd,
      credits: aiCalls.credits,
    })
    .from(aiCalls)
    .orderBy(asc(aiCalls.started_at))
    .all();
}

/**
 * Every AI note whatever its status (live, deleted by the user or the AI,
 * moved to the facts), oldest first, each with its events oldest first: the
 * history is what shows why a note is the way it is.
 */
export function getAiNotesForExport() {
  const notes = db.select().from(aiProfileNotes).orderBy(asc(aiProfileNotes.created_at), asc(sql`rowid`)).all();
  const events = db
    .select()
    .from(aiProfileNoteEvents)
    .orderBy(asc(aiProfileNoteEvents.at), asc(sql`rowid`))
    .all();
  const byNote = new Map<string, typeof events>();
  for (const event of events) {
    const list = byNote.get(event.note_id) ?? [];
    list.push(event);
    byNote.set(event.note_id, list);
  }
  return notes.map((note) => ({ ...note, events: byNote.get(note.id) ?? [] }));
}
