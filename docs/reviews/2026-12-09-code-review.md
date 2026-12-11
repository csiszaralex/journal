# Code review, 2026-12-09

Three read-only reviews of `src/` at commit 65da4e8: security, DRY/SRP/SOLID, and UX/UI.
Line numbers are as of that commit; symbols are named where they help find the spot later.
"Verified" means the claim was re-checked in the code after the review.
"Device" means it was inferred from code and needs a check on a real phone.

## Fix plan

Each batch is one or more commits. The order puts data exposure and data loss first,
then the bugs that already misbehave, then the groundwork the dictation and
encouragement features build on, then refactoring.

1. **Auth at the data source** (S1). Reproduce locally first, then fix.
2. **Private data left on the device after sign-out** (S2, S3, S10).
3. **Data loss in the writing flow** (U2, U3, U4, U14).
4. **Bugs that already misbehave** (D1, D2, D3, D4, D5, D17).
5. **Groundwork for dictation and encouragement** (U1, U6, U7, U8, U9, U13/D6).
6. **Hardening** (S4 to S8, S11, S12).
7. **Refactoring** (D7 to D16, dead code), in small commits, ideally with tests first.
8. **UX polish** (U10 to U32).

## Status, 2026-12-11

All eight batches are committed. Decisions taken along the way, where the fix
differs from what the finding suggests:

- U7 is not a defect (see its row).
- U11: 44px targets below `sm` only, through the `touch-target` utility in
  `globals.css`; desktop keeps its compact sizes. The chip × buttons and the
  template editor's compact score rows stay small.
- U19: besides unticking from the done list, ticking shows a toast with undo,
  because the home list holds open intentions only and drops the row at once.
- U20: every chip has its own ×; the chip itself no longer removes on a tap or
  a double tap, and each removal offers undo.
- U25: only removing a device asks first; the other buttons act at once.
- U30: the theme follows the device until the Settings card picks one; the
  card steps through device, light and dark. The web manifest's colours stay
  dark, as a static file cannot follow the device.
- U31/U32: a streak forgives one missed day and counts days written
  (`src/lib/streak.ts`).

- U5 was in no batch and was fixed afterwards. Idle time is measured on the
  wall clock and shared by every tab, so opening the app, bringing it back
  from the background, or touching it after 30 idle minutes all sign out
  alike (before, a touch could revive the session). The sign-in page returns
  to the page that was open, and `input` events count as activity.

Still open:

- The findings marked "device" were checked in a desktop browser only.

## Security

| # | Severity | Where | Finding |
|---|---|---|---|
| S1 | critical (reproduced: a cookie-less `RSC: 1` request to `/?date=` returned the entry text) | `src/app/(app)/layout.tsx` `AppLayout`; every page under `(app)` except `settings/sessions` | The session is checked only in the layout. Next 16 docs (`node_modules/next/dist/docs/app/guides/authentication.md`, "Layouts and auth checks") say a layout does not stop the page segment from rendering or appearing in the RSC payload. A client-navigation-shaped RSC request without a session could receive entry text by date. Fix: check in a `server-only` data layer (or every page), optionally a `proxy.ts` gate as a second line. |
| S2 | medium | `src/app/sw.ts` (`defaultCache`), `src/actions/auth.ts` | Serwist caches RSC and navigation responses and `/api/*` GETs for 24h; the background-sync queue holds unsent entry bodies; drafts sit in localStorage. Nothing clears them on sign-out or inactivity sign-out. |
| S3 | medium | `src/app/(app)/settings/sessions/page.tsx`, `src/actions/sessions.ts` | Every live session token is sent to the client as the row identifier. Use an opaque id. |
| S4 | low/medium | `next.config.ts` headers | No CSP, no HSTS in the app (Traefik unknown). |
| S5 | low | `src/app/api/sync/route.ts`, `src/app/api/push/*`, `src/app/api/ai/*` | Route handlers parse JSON regardless of Content-Type and do not check Origin; SameSite=Lax does not cover sibling `*.csalex.dev` hosts. |
| S6 | low | `src/lib/validation.ts` push subscribe schema, `src/lib/push.ts` | Push endpoint accepts any URL: blind SSRF into the Docker network (needs a session). Allow `https:` and known push hosts only. |
| S7 | low | `src/lib/rate-limit.ts` client IP | Keyed on the first `X-Forwarded-For` value; spoofable depending on proxy config. |
| S8 | low | `src/lib/auth.ts`, `InactivityTimer` | Server session lifetime is the Auth.js default (30 days); the 30-minute idle rule is client-only. Set `session.maxAge`/`updateAge`. |
| S9 | nit | `src/db/queries/settings.ts` comments | Registration-recovery comments do not match Auth.js behaviour (a lockout, not reopened registration). |
| S10 | nit | `src/app/(app)/settings/devices/page.tsx` | Full subscription rows (incl. `p256dh`, `auth`) go to the client. |
| S11 | nit | `validation.ts`, `entry-utils.ts`, `actions/subscriptions.ts` | No caps on tags/emotions JSON, `device_label`, `timezone`; invalid timezone throws in the preview. |
| S12 | nit | `src/actions/passkeys.ts` | RP ID and origin come from request headers, not `AUTH_URL`. |
| S13 | nit | `package.json` | `react-markdown`, `remark-gfm` are unused. |

Found sound: all server actions enforce the session; SQL is parameterised; no XSS sink;
AI output is forced through zod-validated tools with no side effects; logs and push
payloads carry no diary text; the image runs as `node` and ships no `.env` or DB.

## DRY / SRP / SOLID

| # | Impact | Where | Finding |
|---|---|---|---|
| D1 | high, diverged (verified) | `src/db/queries/export.ts` vs `getEntryTags`/`getEntryEmotions` in `entries.ts` | Export re-implements emotion loading without `orderBy(position)` and without `emoji`: exported emotions lose their order. |
| D2 | high, diverged (verified) | `sendScheduledPreviewAction` vs `src/worker/index.ts` `tick` | The preview claims to match the worker but omits the open-intentions count. One `composeDailyNotification`. |
| D3 | high, bug (verified) | `ProfileForm` sends all questions; `api/ai/profile-questions` caps at 20 | After about 5 generations every further one returns 400. Also the tool schema has no max while the save action does, so over-long questions fail silently. |
| D4 | high, bug (verified) | `src/app/(app)/page.tsx`, `calendar/page.tsx` | `?date=foo` / `?month=foo` reach `format(startOfMonth(Invalid Date))` and throw (500). `summary/new` already validates. Shared `parseISODay`. |
| D5 | medium, diverged | `calendar/page.tsx` legend vs `MOOD_BG`; `SCORE_COLORS` in EntryForm and TemplatesManager | The legend shows colours the cells do not use; three mood palettes; `[1,2,3,4,5]` 7 times. One `lib/score.ts`. |
| D6 | medium | `src/lib/date.ts` vs worker and preview | Worker computes "today" in the device timezone and compares with APP_TZ days; `"Europe/Budapest"` hard-coded 4 more times. |
| D7 | high | `src/app/api/ai/*` | Three routes repeat about 80 lines of skeleton; each output contract is stated in up to 5 places. Shared forced-tool-call helper; prompt builders out of the routes. |
| D8 | high | `src/db/queries/entries.ts` `getEntry`/`listEntries`/`searchEntries` | Row-to-`EntryWithVersion` mapping copied three times; "live entry" predicate 15 times; the worker re-implements `getEntryByDate`. |
| D9 | high | `src/components/journal/EntryForm.tsx` (1,405 lines) | At least six responsibilities; three AI fetchers share about 135 lines. Extract draft hook, AI client, dates hook, submit/offline. |
| D10 | medium | 5 places | Day differences hand-rolled with `/ 86400000`; ISO-day regex declared 9 times; month range 3 times. Move into `lib/date.ts`. |
| D11 | medium | `queries/tags.ts` vs `queries/emotions.ts`, `actions/tags.ts` vs `actions/emotions.ts` | Parallel copies; `resolveTagIds`/`resolveEmotionIds` silently drop bad JSON. |
| D12 | medium | `src/app/api/sync/route.ts` | Post-save side effects copied 3 times; dead `softDeleteEntry` branch; QA limits spread over 4 files. |
| D13 | medium | `actions/subscriptions.ts`, `sw.ts` | Push result-to-audit mapping twice; `'Journal'` literal 7 times; notification tag built twice. |
| D14 | medium | actions, dialogs | Two auth styles in actions; `alert`/`confirm`/7 hand-rolled confirm dialogs; thrown domain errors become a generic message. |
| D15 | low/medium | settings cards and queries | Each numeric setting copied through 5 layers. |
| D17 | medium, bug (reported by the owner, verified) | `EntryForm` `handleRegenerateOne` | Regenerating one question sends only the questions currently in the slots, so the model never sees the versions already rejected for that slot and alternates between two topics. Keep the rejected questions per slot and send them as ones to avoid. |
| D16 | low | EntryCard vs history page; `'daily'|'summary'` 4 times | Small duplications. |
| D18 | low, contract (found 2026-12-10 while writing tests) | `src/db/queries/entries.ts` `UpdateEntryInput` | Omitted scalars carry over from the current version, but omitted tag, emotion and question lists became empty. Not a live bug: the sync route always sends whole lists, and the form leaves `qa_pairs` out precisely when every answer was cleared, so inheriting would have been wrong. Fixed by making the three lists required, so every caller states the full new state. |

Dead code: `getTodayEntryId`, `signInAction`, `updateIntentionAction`, `storedDict`,
`resetRateLimits`; `MissingPeriodStartError` is never caught. The repo has no tests.

## UX / UI

| # | Impact | Where | Finding |
|---|---|---|---|
| U1 | high (verified) | `EntryForm` submit, daily branch | After a daily save the form resets with no toast; the text vanishes until refresh. |
| U2 | high | `EntryForm` offline branch, `/api/sync` `DuplicateDateError` | A second offline save for the same day replaces the first on sync. |
| U3 | high, device | `sw.ts` `fetchDidFail`, `EntryForm` | On a flaky network the UI shows an error while the SW queues the request; a later replay can overwrite a newer save. |
| U4 | high | `EntryForm` draft effect | Draft autosave is debounced 2s with no flush on unmount or `visibilitychange`. |
| U5 | high, device | `InactivityTimer` | Returning from background after 30 min signs out at once with no warning; sign-in always returns to `/`. |
| U6 | high (verified) | `next.config.ts` Permissions-Policy | `microphone=()` blocks in-app dictation. |
| U7 | not a defect (corrected 2026-12-10) | `src/app/layout.tsx`, `I18nProvider` | The server-rendered `<html lang='en'>` is a placeholder: `I18nProvider` sets `document.documentElement.lang` after hydration, and the root layout stays static so the precached offline page works. The earlier "verified" checked only the layout. |
| U8 | high | `src/app` | No `error.tsx`; failed transitions show the default English error page. |
| U9 | medium | worker, `sw.ts` notificationclick | The notification's daily question is lost on tap; it always opens a new window. |
| U10 | medium, device | no `viewport` export | Safe-area insets are probably 0 on iOS. |
| U11 | medium | EntryForm, EntryQuestions, EntryCard | Touch targets 20 to 28px, the Save button included. |
| U12 | medium | `EntryCard` | Card actions are visible on hover only. |
| U13 | medium | `todayInAppTZ` vs `EntryCard` 6am cutoff | Writing at 00:30 lands on the next day. |
| U14 | medium | `OfflineIndicator` | Full page reload when the queue drains; 422 items stay queued forever. |
| U15 | medium | `ProfileForm` | Saves on blur only, toast shown even on failure, no draft. |
| U16 | medium, device | no `loading.tsx` | No pending feedback on navigation. |
| U17 | medium | EntryForm mood/energy | No `aria-pressed`, unlabeled scale ends, poor contrast on yellow. |
| U18 | medium | EntryForm textarea | Barely visible, no label. |
| U19 | medium | `IntentionRow`, `IntentionForm` | Errors swallowed; ticking cannot be undone from home. |
| U20 | medium | `SortableChip`, `TaggablePicker` | Emotion chips need a double tap to remove; tag chips go on one tap with no undo. |
| U21 to U32 | low | various | Nested interactive elements, native `confirm`/`alert`, hand-rolled `<kbd>`, double page padding, devices page without confirmations, calendar day links without names, no reduced-motion handling, toast over the bottom nav, 16 in-sentence dashes in Hungarian strings, theme ignores the OS, unforgiving streak. |

### Writing-flow notes (input for the encouragement design)

Helps: one tap to the textarea from launch, silent draft restore, AI questions, templates,
the gap banner, the streak, push reminders that disappear once you have written.

Hinders: the reminder's question does not reach the app (U9), no reward after saving (U1),
unpredictable passkey re-entry (U5), the midnight day switch (U13), a streak that resets to
nothing (U32), no word count or progress, offline overwrites (U2, U3), and every field on
the page carries the same visual weight as the text.

Before dictation: U6, U7, U4, `InactivityTimer` ignores `input` events, inserting at the
cursor in the reducer-held text, and the 2,000-character limit on answer fields.
