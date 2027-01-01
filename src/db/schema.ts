import { ENTRY_KINDS } from "../lib/entry-kind";
import { AI_FEATURES, AI_PROVIDERS } from "../lib/ai-log/features";
import { AI_NOTE_KINDS } from "../lib/ai-notes-config";
import { RECORDING_EXTENSIONS, RECORDING_SOURCES } from "../lib/recordings/config";
import { DEFAULT_NOTIFY_HOUR, DEFAULT_NOTIFY_MINUTE } from "../lib/reminder-defaults";
import {
  sqliteTable,
  text,
  integer,
  real,
  primaryKey,
  unique,
  uniqueIndex,
  index,
  type AnySQLiteColumn,
} from "drizzle-orm/sqlite-core";

export const entries = sqliteTable(
  "entries",
  {
    id: text("id").primaryKey(),
    created_at: integer("created_at").notNull(),
    deleted_at: integer("deleted_at"),
    current_version_id: text("current_version_id")
      .notNull()
      .references((): AnySQLiteColumn => entryVersions.id),
  },
  (t) => [
    index("entries_deleted_at_idx").on(t.deleted_at),
    index("entries_current_version_id_idx").on(t.current_version_id),
  ]
);

export const entryVersions = sqliteTable(
  "entry_versions",
  {
    id: text("id").primaryKey(),
    entry_id: text("entry_id")
      .notNull()
      .references((): AnySQLiteColumn => entries.id),
    version_number: integer("version_number").notNull(),
    entry_date: text("entry_date").notNull(),
    text: text("text").notNull().default(""),
    mood_score: integer("mood_score"),
    energy_score: integer("energy_score"),
    edited_at: integer("edited_at").notNull(),
    client_id: text("client_id").unique(),
    // 'daily' = one calendar day (entry_date). 'summary' = a range recap:
    // period_start .. entry_date, written after a break in journaling.
    kind: text("kind", { enum: ENTRY_KINDS }).notNull().default("daily"),
    period_start: text("period_start"),
  },
  (t) => [
    unique("entry_version_unique").on(t.entry_id, t.version_number),
    index("entry_versions_entry_id_idx").on(t.entry_id),
    index("entry_versions_entry_date_idx").on(t.entry_date),
    index("entry_versions_kind_idx").on(t.kind),
  ]
);

export const tags = sqliteTable(
  "tags",
  {
    id: text("id").primaryKey(),
    name: text("name").unique().notNull(),
    display_name: text("display_name").notNull(),
    color: text("color").notNull().default("#9ca3af"),
    created_at: integer("created_at").notNull(),
  },
  (t) => [index("tags_name_idx").on(t.name)]
);

export const entryVersionTags = sqliteTable(
  "entry_version_tags",
  {
    version_id: text("version_id")
      .notNull()
      .references(() => entryVersions.id),
    tag_id: text("tag_id")
      .notNull()
      .references(() => tags.id),
  },
  (t) => [
    primaryKey({ columns: [t.version_id, t.tag_id] }),
    index("entry_version_tags_tag_id_idx").on(t.tag_id),
  ]
);

export const emotions = sqliteTable(
  "emotions",
  {
    id: text("id").primaryKey(),
    name: text("name").unique().notNull(),
    display_name: text("display_name").notNull(),
    color: text("color").notNull().default("#9ca3af"),
    emoji: text("emoji"),
    created_at: integer("created_at").notNull(),
  },
  (t) => [index("emotions_name_idx").on(t.name)]
);

export const entryVersionEmotions = sqliteTable(
  "entry_version_emotions",
  {
    version_id: text("version_id")
      .notNull()
      .references(() => entryVersions.id),
    emotion_id: text("emotion_id")
      .notNull()
      .references(() => emotions.id),
    position: integer("position").notNull().default(0),
  },
  (t) => [
    primaryKey({ columns: [t.version_id, t.emotion_id] }),
    index("entry_version_emotions_emotion_id_idx").on(t.emotion_id),
  ]
);

export const entryQaPairs = sqliteTable(
  "entry_qa_pairs",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    entry_version_id: text("entry_version_id")
      .notNull()
      .references(() => entryVersions.id, { onDelete: "cascade" }),
    position: integer("position").notNull(),
    question: text("question").notNull(),
    answer: text("answer").notNull(),
    created_at: integer("created_at").notNull(),
  },
  (t) => [
    uniqueIndex("uniq_qa_version_position").on(
      t.entry_version_id,
      t.position
    ),
  ]
);

export const pushSubscriptions = sqliteTable("push_subscriptions", {
  id: text("id").primaryKey(),
  endpoint: text("endpoint").unique().notNull(),
  p256dh: text("p256dh").notNull(),
  auth: text("auth").notNull(),
  device_label: text("device_label").notNull().default("Unknown device"),
  user_agent: text("user_agent"),
  // The language this device asked for when it subscribed. Nullable, and
  // deliberately without a default: null means nobody recorded one, which is
  // true of every row that predates the column, and is a different fact from
  // "this device asked for English". Only consulted while the app-level locale
  // setting is unset — see localeForSubscription in src/lib/push.ts.
  locale: text("locale"),
  timezone: text("timezone").notNull().default("Europe/Budapest"),
  notify_hour: integer("notify_hour").notNull().default(DEFAULT_NOTIFY_HOUR),
  notify_minute: integer("notify_minute").notNull().default(DEFAULT_NOTIFY_MINUTE),
  // Saturday and Sunday get their own time. Migration 0023 copied each existing
  // row's weekday time here, so nobody's reminder moved when the column arrived.
  notify_hour_weekend: integer("notify_hour_weekend").notNull().default(DEFAULT_NOTIFY_HOUR),
  notify_minute_weekend: integer("notify_minute_weekend")
    .notNull()
    .default(DEFAULT_NOTIFY_MINUTE),
  enabled: integer("enabled").notNull().default(1),
  created_at: integer("created_at").notNull(),
  last_seen_at: integer("last_seen_at").notNull(),
});

export const notificationsSent = sqliteTable(
  "notifications_sent",
  {
    subscription_id: text("subscription_id")
      .notNull()
      .references(() => pushSubscriptions.id),
    date: text("date").notNull(),
    sent_at: integer("sent_at").notNull(),
    // What happened to the day's reminder after it was sent. Times are epoch ms;
    // null means the event has not happened that day.
    snooze_count: integer("snooze_count").notNull().default(0),
    snoozed_until: integer("snoozed_until"),
    opened_at: integer("opened_at"),
    dismissed_at: integer("dismissed_at"),
  },
  (t) => [primaryKey({ columns: [t.subscription_id, t.date] })]
);

export const auditLog = sqliteTable("audit_log", {
  id: text("id").primaryKey(),
  event: text("event").notNull(),
  ip: text("ip"),
  user_agent: text("user_agent"),
  metadata: text("metadata"),
  created_at: integer("created_at").notNull(),
});

export const entryTemplates = sqliteTable("entry_templates", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  text: text("text").notNull().default(""),
  default_mood: integer("default_mood"),
  default_energy: integer("default_energy"),
  created_at: integer("created_at").notNull(),
});

export const intentions = sqliteTable(
  "intentions",
  {
    id: text("id").primaryKey(),
    text: text("text").notNull(),
    category: text("category"),
    due_date: text("due_date"),
    status: text("status").notNull().default("open"),
    completed_at: integer("completed_at"),
    created_at: integer("created_at").notNull(),
    updated_at: integer("updated_at").notNull(),
    deleted_at: integer("deleted_at"),
  },
  (t) => [
    index("intentions_status_idx").on(t.status),
    index("intentions_due_date_idx").on(t.due_date),
    index("intentions_category_idx").on(t.category),
  ]
);

export const intentionCategoryColors = sqliteTable(
  "intention_category_colors",
  {
    name: text("name").primaryKey(),
    color: text("color").notNull(),
  }
);

export const appSettings = sqliteTable("app_settings", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
});

export const userProfileQa = sqliteTable("user_profile_qa", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  position: integer("position").notNull(),
  question: text("question").notNull(),
  answer: text("answer"),
  created_at: integer("created_at").notNull(),
});

// Short facts the user wrote about themselves, in the order they listed them.
export const userProfileFacts = sqliteTable("user_profile_facts", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  position: integer("position").notNull(),
  text: text("text").notNull(),
  created_at: integer("created_at").notNull(),
  updated_at: integer("updated_at").notNull(),
});

// Snapshots of the whole profile (the bio in app_settings plus user_profile_qa
// and user_profile_facts, which stay the editable working copy). Every profile
// write updates the latest version or adds one (decideSnapshot); a version an
// AI call has used is locked.
export const profileVersions = sqliteTable("profile_versions", {
  id: text("id").primaryKey(),
  version_number: integer("version_number").notNull().unique(),
  bio: text("bio").notNull().default(""),
  // JSON array of ProfileQaSnapshot, ordered by position.
  qa: text("qa").notNull(),
  // JSON array of ProfileFactSnapshot, ordered by position. Versions from before
  // the facts existed hold the default.
  facts: text("facts").notNull().default("[]"),
  created_at: integer("created_at").notNull(),
  updated_at: integer("updated_at").notNull(),
  locked_at: integer("locked_at"),
});

// A system prompt an AI call sent, stored once per distinct text and referred
// to by its sha256 (hex) from ai_calls.system_hash.
export const aiSystemPrompts = sqliteTable("ai_system_prompts", {
  hash: text("hash").primaryKey(),
  text: text("text").notNull(),
  created_at: integer("created_at").notNull(),
});

// One row per logical model or transcription call (the SDK's own retries are
// not rows). Written by src/lib/ai-log/logged.ts. Token, audio and cost columns
// are null when unknown: a thrown call has no usage, a transcription no tokens.
export const aiCalls = sqliteTable(
  "ai_calls",
  {
    id: text("id").primaryKey(),
    started_at: integer("started_at").notNull(),
    duration_ms: integer("duration_ms").notNull(),
    provider: text("provider", { enum: AI_PROVIDERS }).notNull(),
    model: text("model").notNull(),
    feature: text("feature", { enum: AI_FEATURES }).notNull(),
    // 'ok', or the AiFailure code, the Scribe reason or the thrown error's name.
    outcome: text("outcome").notNull(),
    system_hash: text("system_hash").references(() => aiSystemPrompts.hash),
    // The user message as sent, or with placeholders (src/lib/ai-log/placeholders.ts)
    // when `placeholders` is true.
    user_text: text("user_text"),
    placeholders: integer("placeholders", { mode: "boolean" }).notNull().default(false),
    // sha256 (hex) of the user message as sent, kept only with placeholders: the
    // page checks that the expansion still matches it (src/lib/ai-log/hash.ts).
    user_text_sha256: text("user_text_sha256"),
    response_text: text("response_text"),
    stop_reason: text("stop_reason"),
    input_tokens: integer("input_tokens"),
    output_tokens: integer("output_tokens"),
    cache_read_tokens: integer("cache_read_tokens"),
    cache_write_tokens: integer("cache_write_tokens"),
    // Part of output_tokens, kept for display.
    thinking_tokens: integer("thinking_tokens"),
    audio_ms: integer("audio_ms"),
    audio_bytes: integer("audio_bytes"),
    cost_usd: real("cost_usd"),
    credits: real("credits"),
    // JSON: route extras such as mode and count.
    meta: text("meta"),
  },
  (t) => [index("ai_calls_started_at_idx").on(t.started_at)]
);

// What the AI has noted about the user. A note is edited only through its
// events; a deleted or moved note never becomes live again.
export const aiProfileNotes = sqliteTable("ai_profile_notes", {
  id: text("id").primaryKey(),
  kind: text("kind", { enum: AI_NOTE_KINDS }).notNull(),
  text: text("text").notNull(),
  status: text("status", { enum: ["live", "deleted", "moved"] })
    .notNull()
    .default("live"),
  created_at: integer("created_at").notNull(),
  updated_at: integer("updated_at").notNull(),
});

// Append-only history of the notes: rows are inserted, never updated or deleted.
// `text` is the note's text after the event (the last text for a delete or move).
export const aiProfileNoteEvents = sqliteTable(
  "ai_profile_note_events",
  {
    id: text("id").primaryKey(),
    note_id: text("note_id")
      .notNull()
      .references(() => aiProfileNotes.id),
    op: text("op", { enum: ["add", "update", "delete", "user_delete", "move"] }).notNull(),
    text: text("text").notNull(),
    reason: text("reason"),
    entry_version_id: text("entry_version_id").references(() => entryVersions.id),
    ai_call_id: text("ai_call_id").references(() => aiCalls.id),
    at: integer("at").notNull(),
  },
  (t) => [index("ai_profile_note_events_note_id_idx").on(t.note_id)]
);

// Dictated or uploaded audio, kept RECORDING_RETENTION_DAYS from created_at
// (src/lib/recordings/config.ts); the file is <AUDIO_DIR>/<id>.<ext>
// (src/lib/recordings/store.ts). `transcript` is set by the first successful
// transcription and never overwritten; a later one writes `retranscript`.
export const recordings = sqliteTable(
  "recordings",
  {
    // A UUID: the file name is built from it.
    id: text("id").primaryKey(),
    created_at: integer("created_at").notNull(),
    journal_date: text("journal_date").notNull(),
    // The form field the audio was dictated into.
    field: text("field").notNull(),
    source: text("source", { enum: RECORDING_SOURCES }).notNull(),
    mime: text("mime").notNull(),
    ext: text("ext", { enum: RECORDING_EXTENSIONS }).notNull(),
    bytes: integer("bytes").notNull(),
    audio_ms: integer("audio_ms"),
    transcript: text("transcript"),
    corrected: integer("corrected", { mode: "boolean" }).notNull().default(false),
    retranscript: text("retranscript"),
    retranscript_corrected: integer("retranscript_corrected", { mode: "boolean" }),
  },
  (t) => [index("recordings_created_at_idx").on(t.created_at)]
);

export type Recording = typeof recordings.$inferSelect;
export type NewRecording = typeof recordings.$inferInsert;

// Auth.js tables — generated by @auth/drizzle-adapter, declared here for Drizzle Kit awareness
export const authUsers = sqliteTable("user", {
  id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  name: text("name"),
  email: text("email").unique().notNull(),
  emailVerified: integer("emailVerified", { mode: "timestamp_ms" }),
  image: text("image"),
});

export const authAccounts = sqliteTable(
  "account",
  {
    userId: text("userId")
      .notNull()
      .references(() => authUsers.id, { onDelete: "cascade" }),
    type: text("type").notNull(),
    provider: text("provider").notNull(),
    providerAccountId: text("providerAccountId").notNull(),
    refresh_token: text("refresh_token"),
    access_token: text("access_token"),
    expires_at: integer("expires_at"),
    token_type: text("token_type"),
    scope: text("scope"),
    id_token: text("id_token"),
    session_state: text("session_state"),
  },
  (t) => [primaryKey({ columns: [t.provider, t.providerAccountId] })]
);

export const authSessions = sqliteTable("session", {
  sessionToken: text("sessionToken").primaryKey(),
  userId: text("userId")
    .notNull()
    .references(() => authUsers.id, { onDelete: "cascade" }),
  expires: integer("expires", { mode: "timestamp_ms" }).notNull(),
  name: text("name"),
  userAgent: text("userAgent"),
  createdAt: integer("createdAt", { mode: "timestamp_ms" }),
});

export const authVerificationTokens = sqliteTable(
  "verificationToken",
  {
    identifier: text("identifier").notNull(),
    token: text("token").notNull(),
    expires: integer("expires", { mode: "timestamp_ms" }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.identifier, t.token] })]
);

export const authAuthenticators = sqliteTable(
  "authenticator",
  {
    credentialID: text("credentialID").unique().notNull(),
    userId: text("userId")
      .notNull()
      .references(() => authUsers.id, { onDelete: "cascade" }),
    providerAccountId: text("providerAccountId").notNull(),
    credentialPublicKey: text("credentialPublicKey").notNull(),
    counter: integer("counter").notNull(),
    credentialDeviceType: text("credentialDeviceType").notNull(),
    credentialBackedUp: integer("credentialBackedUp", {
      mode: "boolean",
    }).notNull(),
    transports: text("transports"),
    name: text("name"),
    createdAt: integer("createdAt", { mode: "timestamp_ms" }),
  },
  (t) => [primaryKey({ columns: [t.userId, t.credentialID] })]
);
