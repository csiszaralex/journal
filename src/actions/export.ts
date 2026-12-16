"use server";

import {
  getAiCallsForExport,
  getAiNotesForExport,
  getAllEmotionsForExport,
  getAllEntriesForExport,
  getAllTagsForExport,
  getAuditLogForExport,
  getIntentionCategoryColorsForExport,
  getIntentionsForExport,
  getProfileFactsForExport,
  getProfileQaForExport,
  getProfileVersionsForExport,
  getPushSubscriptionsForExport,
  getSettingsForExport,
  getTemplatesForExport,
} from "@/db/queries/export";
import { logAudit } from "@/db/queries/audit";
import { getDict } from "@/i18n/request";
import { buildMarkdownExport } from "@/lib/export-markdown";
import { authActionClient } from "@/lib/safe-action";

// 2 added the entries' Q&A pairs plus templates, intentions (with their category
// colours), the profile Q&A and the settings table — everything the app stores
// that the user wrote, rather than only the parts that existed when v1 shipped.
// 3 added the profile versions.
// 4 added the AI calls, numbers only (no prompt or reply text).
// 5 added the user's own profile facts (and `facts` on every profile version).
// 6 added the AI's notes about the user, every status, each with its events.
//
// Still out, on purpose: the push subscriptions' p256dh/auth keys (device
// secrets, unusable from a file), the Auth.js user/session/passkey tables
// (credentials do not belong in a downloadable dump, and a passkey cannot be
// restored from one), and notifications_sent (each device's per-day reminder
// record: when it was sent, opened, dismissed or postponed. The worker's and
// the service worker's state about the reminders, not anything the user wrote),
// and the AI log's texts (prompts, replies, transcripts: what the user kept of
// them is in the entries already).
const SCHEMA_VERSION = 6;

export const exportJsonAction = authActionClient.action(async () => {
  const data = {
    schema_version: SCHEMA_VERSION,
    exported_at: new Date().toISOString(),
    entries: getAllEntriesForExport(),
    tags: getAllTagsForExport(),
    emotions: getAllEmotionsForExport(),
    templates: getTemplatesForExport(),
    intentions: getIntentionsForExport(),
    intention_category_colors: getIntentionCategoryColorsForExport(),
    profile_qa: getProfileQaForExport(),
    profile_facts: getProfileFactsForExport(),
    profile_versions: getProfileVersionsForExport(),
    ai_notes: getAiNotesForExport(),
    settings: getSettingsForExport(),
    push_subscriptions: getPushSubscriptionsForExport(),
    audit_log: getAuditLogForExport(),
    ai_calls: getAiCallsForExport(),
  };

  logAudit("export.json", { entry_count: data.entries.length });

  return JSON.stringify(data, null, 2);
});

export const exportMarkdownAction = authActionClient.action(async () => {
  const { markdown, entryCount } = buildMarkdownExport(getAllEntriesForExport(), await getDict());

  logAudit("export.markdown", { entry_count: entryCount });

  return markdown;
});
