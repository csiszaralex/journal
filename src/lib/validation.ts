import { entryTemplates, entryVersions, pushSubscriptions } from '@/db/schema';
import type { Dictionary } from '@/i18n/dictionary';
import { ISO_DAY_PATTERN } from '@/lib/date';
import { TAXONOMY_ITEMS_PER_ENTRY_MAX, TAXONOMY_NAME_MAX_LENGTH } from '@/lib/taxonomy-config';
import { createInsertSchema } from 'drizzle-zod';
import { z } from 'zod';
import { ENTRY_KINDS, type EntryKind } from '@/lib/entry-kind';

// Why the message-bearing schemas are factories rather than module constants.
//
// A schema built at import time can carry only one language's messages, and
// this app has no single language to build with: the setting decides when one
// has been chosen, and `Accept-Language` decides when it has not, both per
// request. Zod's global locale config (`z.config(z.locales.hu())`) is exactly
// the wrong tool for that — it is process-wide and set once, so the first
// visitor's language would be served to the next one.
//
// So the dictionary is a parameter. `entryInputSchema` is used on both sides of
// the wire — the entry form validates with it before posting, POST /api/sync
// re-applies it on arrival — and each side builds its own from the dictionary
// it already has: `useI18n()` in the component, `await getDict()` on the server.
//
// The schemas with no custom message (the two push payloads) stay constants:
// their failures never reach a person, because the routes answer them with a
// message of their own.


function scoreField(d: Dictionary) {
  return z.preprocess(
    (v) => (v === '' || v === null || v === undefined ? undefined : Number(v)),
    z
      .number()
      .int()
      .min(1, d.errors.validation.scoreRange)
      .max(5, d.errors.validation.scoreRange)
      .optional(),
  );
}

/**
 * An entry's tags or emotions, as the form sends them: a JSON array of names in
 * one string field. Parsed here so a malformed or oversized list is refused
 * with the rest of the payload; it used to be dropped silently on save, and the
 * entry was stored without it.
 */
function taxonomyNamesField(d: Dictionary) {
  return z
    .string()
    .default('[]')
    .transform((json, ctx) => {
      try {
        return JSON.parse(json) as unknown;
      } catch {
        ctx.addIssue({ code: 'custom', message: d.errors.validation.invalidInput });
        return z.NEVER;
      }
    })
    .pipe(
      z
        .string()
        .trim()
        .min(1)
        .max(TAXONOMY_NAME_MAX_LENGTH)
        .array()
        .max(TAXONOMY_ITEMS_PER_ENTRY_MAX),
    );
}

/** The longest entry text the schema accepts (also the dictation limit). */
export const ENTRY_TEXT_MAX_LENGTH = 100000;

/** The entry payload without the period rule — what the sync route extends
 *  before re-applying `refineEntryPeriod`. */
export function makeEntryInputObjectSchema(d: Dictionary) {
  return createInsertSchema(entryVersions, {
    entry_date: (s) => s.regex(ISO_DAY_PATTERN, d.errors.validation.dateFormat),
    // No message: 100 000 characters is past anything a person types into the
    // box, so the built-in one is for a broken client, not for a reader.
    text: (s) => s.max(ENTRY_TEXT_MAX_LENGTH),
    mood_score: scoreField(d),
    energy_score: scoreField(d),
  })
    .pick({
      entry_date: true,
      text: true,
      mood_score: true,
      energy_score: true,
    })
    .extend({
      tags: taxonomyNamesField(d),
      emotions: taxonomyNamesField(d),
      kind: z.enum(ENTRY_KINDS).optional(),
      period_start: z.preprocess(
        (v) => (v === '' || v === null ? undefined : v),
        z.string().regex(ISO_DAY_PATTERN, d.errors.validation.dateFormat).optional(),
      ),
    });
}

/**
 * A summary spans period_start..entry_date; a daily entry has no period.
 * Shared so the sync route can re-apply it after .extend().
 *
 * Curried on the dictionary so the result is still the plain refiner
 * `.superRefine()` wants: `.superRefine(refineEntryPeriod(d))`.
 */
export function refineEntryPeriod(d: Dictionary) {
  return function (
    val: { kind?: EntryKind; entry_date: string; period_start?: string },
    ctx: z.RefinementCtx,
  ): void {
    const kind = val.kind ?? 'daily';
    if (kind === 'summary') {
      if (!val.period_start) {
        ctx.addIssue({
          code: 'custom',
          path: ['period_start'],
          message: d.errors.validation.summaryNeedsStart,
        });
        return;
      }
      if (val.period_start > val.entry_date) {
        ctx.addIssue({
          code: 'custom',
          path: ['period_start'],
          message: d.errors.validation.startAfterEnd,
        });
      }
    } else if (val.period_start) {
      ctx.addIssue({
        code: 'custom',
        path: ['period_start'],
        message: d.errors.validation.dailyHasNoPeriod,
      });
    }
  };
}

export function makeEntryInputSchema(d: Dictionary) {
  return makeEntryInputObjectSchema(d).superRefine(refineEntryPeriod(d));
}

/** The parsed entry payload. Derived from the factory's return type, so it does
 *  not depend on which language built the schema. */
export type EntryInput = z.infer<ReturnType<typeof makeEntryInputSchema>>;

/** The longest name a device can be given on the devices page. */
export const DEVICE_LABEL_MAX_LENGTH = 60;

/** Whether the runtime knows a time zone by this name. The worker converts the
 *  device's clock with it, and an unknown name there gives an Invalid Date. */
function isTimeZone(value: string): boolean {
  try {
    new Intl.DateTimeFormat('en', { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

function timeZone(s: z.ZodString) {
  return s.max(64).refine(isTimeZone);
}

export const timeZoneSchema = timeZone(z.string());

// The push services browsers subscribe through. The endpoint is a URL the
// server later POSTs to, so accepting any URL would let a session point that
// request anywhere, the containers on the Docker network included.
const PUSH_SERVICE_HOSTS = [
  'fcm.googleapis.com', // Chrome, Android
  'updates.push.services.mozilla.com', // Firefox
  'web.push.apple.com', // Safari, iOS
  '.notify.windows.com', // Edge, Windows (per-region subdomains)
];

function isPushServiceUrl(value: string): boolean {
  const url = URL.parse(value);
  if (!url || url.protocol !== 'https:') return false;
  return PUSH_SERVICE_HOSTS.some((host) =>
    host.startsWith('.') ? url.hostname.endsWith(host) : url.hostname === host,
  );
}

export const pushSubscribeSchema = createInsertSchema(pushSubscriptions, {
  endpoint: (s) => s.url().refine(isPushServiceUrl),
  timezone: timeZone,
})
  .pick({
    endpoint: true,
    timezone: true,
  })
  .extend({
    keys: z.object({
      p256dh: z.string().min(1),
      auth: z.string().min(1),
    }),
  });

// Not picked from the subscribe schema: removing a subscription made before the
// host list existed must still work.
export const pushUnsubscribeSchema = z.object({ endpoint: z.url() });

export function makeTemplateSchema(d: Dictionary) {
  return createInsertSchema(entryTemplates, {
    name: (s) =>
      s
        .min(1, d.errors.validation.templateNameRequired)
        .max(60, d.errors.validation.templateNameTooLong),
    // No message, for the same reason as an entry's text: the editor's textarea
    // is not where a 10 000-character overrun comes from.
    text: (s) => s.max(10000),
    default_mood: scoreField(d),
    default_energy: scoreField(d),
  }).omit({
    id: true,
    created_at: true,
  });
}
