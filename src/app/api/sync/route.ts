export const dynamic = "force-dynamic";

import { after, NextRequest, NextResponse } from "next/server";
import { refusedWrite } from "@/lib/api-route";
import { auth } from "@/lib/auth";
import {
  createEntry,
  updateEntry,
  DuplicateDateError,
  type EntryWithVersion,
} from "@/db/queries/entries";
import { logAudit } from "@/db/queries/audit";
import { makeEntryInputObjectSchema, refineEntryPeriod } from "@/lib/validation";
import { getDict, getLocale } from "@/i18n/request";
import type { Locale } from "@/i18n/locales";
import type { Dictionary } from "@/i18n/dictionary";
import { resolveEmotionIds, resolveTagIds } from "@/lib/entry-utils";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { dismissNotificationsForDate } from "@/lib/push";
import { updateProfileNotes } from "@/lib/ai-notes-runner";
import {
  QA_ANSWER_MAX_LENGTH,
  QA_PAIRS_PER_ENTRY_MAX,
  QA_QUESTION_MAX_LENGTH,
} from "@/lib/ai/question-config";

const qaPairsSchema = z
  .array(
    z.object({
      position: z.number().int().min(0).max(QA_PAIRS_PER_ENTRY_MAX - 1),
      question: z.string().min(1).max(QA_QUESTION_MAX_LENGTH),
      answer: z.string().min(1).max(QA_ANSWER_MAX_LENGTH),
    }),
  )
  .max(QA_PAIRS_PER_ENTRY_MAX)
  .optional();

/**
 * What follows every save: the audit line, the pages that show the entry, and
 * the day's reminder, closed once that day has its daily entry. A summary ending
 * that day does not close it. Everything is read from the saved version, which
 * is authoritative over the payload (an omitted kind inherits on update).
 * Once the response has gone out, the AI updates its profile notes
 * (updateProfileNotes), so the save neither waits for nor fails on it; the
 * notes are written in `locale`, the request's language, resolved here because
 * the writer runs without request APIs.
 */
function afterEntrySaved(
  saved: EntryWithVersion,
  how: { created: true } | { created: false; from?: "createEntry" },
  locale: Locale,
) {
  const { id, version } = saved;
  if (how.created) {
    logAudit("entry.create", { entry_id: id, entry_date: version.entry_date, via: "sync" });
  } else {
    logAudit("entry.update", {
      entry_id: id,
      version: version.version_number,
      via: "sync",
      ...(how.from ? { from: how.from } : {}),
    });
  }
  revalidatePath("/");
  if (!how.created) revalidatePath(`/entry/${id}`);
  if (version.kind === "daily") {
    dismissNotificationsForDate(version.entry_date).catch(() => {});
  }
  // In its own try: the entry is stored by now, so a failure to register the
  // writer must not answer the save with a 500 (and get it retried).
  try {
    after(() => updateProfileNotes(saved, locale));
  } catch (err) {
    console.error("[sync/after]", err instanceof Error ? err.name : "exception");
  }
}

// Built per request rather than once at import: the payload schema carries the
// messages the entry form shows, and which language those are in is decided per
// request. See the note at the top of `@/lib/validation`.
function makeSyncRequestSchema(d: Dictionary) {
  const entryPayload = makeEntryInputObjectSchema(d);
  const withPeriodRule = refineEntryPeriod(d);
  return z.discriminatedUnion("action", [
    z.object({
      action: z.literal("createEntry"),
      payload: entryPayload.extend({ qa_pairs: qaPairsSchema }).superRefine(withPeriodRule),
      clientId: z.string().optional(),
    }),
    z.object({
      action: z.literal("updateEntry"),
      payload: entryPayload
        .extend({ entry_id: z.string(), qa_pairs: qaPairsSchema })
        .superRefine(withPeriodRule),
      clientId: z.string().optional(),
    }),
  ]);
}

export async function POST(req: NextRequest) {
  // No noRetry: a refused save from this app's own queue would be a bug here,
  // and keeping it queued loses nothing while dropping it would lose the entry.
  const refused = await refusedWrite(req);
  if (refused) return NextResponse.json({ ok: false, error: refused }, { status: 403 });

  const d = await getDict();
  const locale = await getLocale();
  const session = await auth();
  if (!session)
    return NextResponse.json({ ok: false, error: d.errors.api.unauthorized }, { status: 401 });

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ ok: false, error: d.errors.api.invalidJson }, { status: 400 });
  }

  const parsed = makeSyncRequestSchema(d).safeParse(body);
  if (!parsed.success) {
    // Validation failures must NOT be retried by the client.
    //
    // The first issue's message, not `error.message`: that one is the raw JSON
    // dump of every issue, and the entry form puts whatever arrives here
    // straight in front of the user. The fallback covers a failure that
    // somehow carried no issue at all.
    return NextResponse.json(
      {
        ok: false,
        error: parsed.error.issues[0]?.message ?? d.errors.validation.invalidInput,
        noRetry: true,
      },
      { status: 422 }
    );
  }

  const { action, payload, clientId } = parsed.data;

  try {
    if (action === "createEntry") {
      const { text, mood_score, energy_score, entry_date, tags, emotions, qa_pairs, kind, period_start } =
        payload;
      const tag_ids = resolveTagIds(tags);
      const emotion_ids = resolveEmotionIds(emotions);
      try {
        const created = createEntry({
          entry_date,
          text,
          mood_score,
          energy_score,
          tag_ids,
          emotion_ids,
          client_id: clientId,
          qa_pairs,
          kind,
          period_start,
        });
        afterEntrySaved(created, { created: true }, locale);
        return NextResponse.json({ ok: true, id: created.id });
      } catch (err) {
        if (!(err instanceof DuplicateDateError)) throw err;
        // Concurrent tab or stale client tried to create a second entry for this date.
        // Convert to an update of the existing one.
        const updated = updateEntry(err.entryId, {
          entry_date,
          text,
          mood_score,
          energy_score,
          tag_ids,
          emotion_ids,
          // Left out by the form when every answer was cleared (see UpdateEntryInput).
          qa_pairs: qa_pairs ?? [],
          kind,
          period_start,
        });
        if (!updated) {
          return NextResponse.json({ ok: false, error: d.errors.api.entryNotFound, noRetry: true }, { status: 404 });
        }
        afterEntrySaved(updated, { created: false, from: "createEntry" }, locale);
        return NextResponse.json({ ok: true, id: err.entryId });
      }
    }

    if (action === "updateEntry") {
      const { entry_id, text, mood_score, energy_score, entry_date, tags, emotions, qa_pairs, kind, period_start } =
        payload;
      let updated: ReturnType<typeof updateEntry>;
      try {
        updated = updateEntry(entry_id, {
          entry_date,
          text,
          mood_score,
          energy_score,
          tag_ids: resolveTagIds(tags),
          emotion_ids: resolveEmotionIds(emotions),
          qa_pairs: qa_pairs ?? [],
          kind,
          period_start,
        });
      } catch (err) {
        if (!(err instanceof DuplicateDateError)) throw err;
        // Turning a summary into a daily entry on a date that already has one.
        // Unlike the createEntry path there is nothing to recover to — merging two
        // distinct entries is not this route's call — so report it and don't retry.
        return NextResponse.json(
          { ok: false, error: d.errors.api.duplicateEntryDate, noRetry: true },
          { status: 409 },
        );
      }
      if (!updated) {
        return NextResponse.json({ ok: false, error: d.errors.api.entryNotFound, noRetry: true }, { status: 404 });
      }
      afterEntrySaved(updated, { created: false }, locale);
      return NextResponse.json({ ok: true, id: entry_id });
    }
  } catch (err) {
    console.error("[sync]", err);
    return NextResponse.json({ ok: false, error: d.errors.api.internalError }, { status: 500 });
  }

  return NextResponse.json({ ok: false, error: d.errors.api.unknownAction }, { status: 400 });
}
