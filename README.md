# Journal

A single-user personal journal app: daily entries with mood/energy tracking, tags and ordered emotions, AI-generated reflective questions (Anthropic), period summaries after long gaps, intentions (to-dos with categories), full per-version edit history, calendar view, FTS5 full-text search, stats charts, entry templates, JSON/Markdown export, PWA install with offline write queue, per-device push notification reminders, and an in-app audit log. Deployed at `naplo.csalex.dev`.

Stack: Next.js 16 (App Router, Webpack) · React 19 · TypeScript · Drizzle ORM + better-sqlite3 (WAL + FTS5) · Auth.js v5 with the passkey/WebAuthn provider · Tailwind v4 + shadcn/ui (Base UI) · Serwist (PWA + BackgroundSync) · web-push + node-cron (separate worker process) · Anthropic SDK · Litestream → Cloudflare R2.

---

## Local development

```bash
cp .env.example .env.local   # fill in all values (see Environment variables)
pnpm install
pnpm dev                     # http://localhost:3000
```

Migrations run automatically at app boot from [src/db/client.ts](src/db/client.ts#L19) against the files in [drizzle/](drizzle/). If you change the schema, use `pnpm db:generate` to create a new migration; the next boot picks it up.

The notification scheduler is a separate process. Run it in a second terminal:

```bash
pnpm worker:dev
```

Generate VAPID keys once (back them up — losing them invalidates every push subscription):

```bash
pnpm vapid:generate
# copy the output into .env.local
```

Useful scripts: `pnpm lint`, `pnpm typecheck`, `pnpm build`, `pnpm db:studio`, `pnpm db:push`. Run `pnpm lint` before `pnpm typecheck` (typecheck generates route types first).

---

## Features

- **Entries** — plain-text body (up to 100k chars; Markdown is _not_ rendered yet), optional 1–5 mood and energy, tags, ordered emotions (with optional emoji), and saved AI Q&A pairs. Any `entry_date` (past or future) is allowed; **one daily entry per date** — a duplicate create is converted into an update on the sync endpoint. Templates can pre-fill text/mood/energy when those fields are empty. New-entry drafts autosave to `localStorage` per date.
- **Summary entries** — `kind = 'summary'` with a `period_start … entry_date` range, written by the user after a gap. Excluded from streak, gap detection, stats, and calendar mood colouring; shown in search, the calendar panel (amber band on covered days), and AI history. The home page offers one via a gap banner when the last daily entry is ≥ `summary_gap_days` (Settings, 3–60, default 7) days old.
- **AI (Anthropic, `QUESTIONS_MODEL` in [src/lib/ai/model-config.ts](src/lib/ai/model-config.ts))** — three manual, non-streaming, structured-output endpoints under `/api/ai/`: `questions` (reflective questions from the last N non-empty entries — `ai_history_days`, 1–14, default 3 — the current draft, the profile, and, in summary mode, the period's intentions), `emotions` (up to 3 emotion suggestions from the draft), and `profile-questions` (interview questions for the profile). Each has an in-process 5 s per-user rate limit. A fourth call is automatic: the AI notes writer (see **Profile**), on by default, runs with the same model after each save through `/api/sync` of an entry dated within the last 7 days (`AI_NOTES_RECENT_DAYS`) whose text or answers changed, once the save has answered; it sends the recent entries (as many as `ai_history_entries`, plus the saved one), the profile and the AI's notes, is not rate limited (at most one run at a time and one waiting), gets 90 s with no retry (`AI_NOTES_TIMEOUT_MS`), and is logged under `profile-notes`; a failure never fails the save. Every call is recorded in the AI log (`ai_calls`, browsable at `/settings/ai-log`; code in `src/lib/ai-log/`) with its prompt, answer, tokens and cost, the quoted entry and profile texts stored as references to their versions where they can be (a passage of at least `MIN_PLACEHOLDER_CHARS` characters whose round trip checks out; the row keeps the sent message's sha256, and the page warns if a quoted text no longer expands to it). Only answered questions are persisted (`entry_qa_pairs`).
- **Dictation** — a mic in the bottom-right corner of the entry text and of each AI answer field (`DictationTextarea`). The browser records with `MediaRecorder` (64 kbit/s, at most 10 minutes, earlier if the bitrate the browser reports would fill the 10 MB cap) and posts the audio to `POST /api/transcribe`, which sends it to ElevenLabs Scribe v2 with the server's key: always as Hungarian (`DICTATION_LANGUAGE`, whatever the UI language), no audio-event tags. The server saves the audio before transcribing it (`recordings` table, the file in `audio/` next to the database, named by a UUID the browser makes), so a retry does not send it again unless the server no longer has it. A recording is kept for 30 days (`RECORDING_RETENTION_DAYS` in [src/lib/recordings/config.ts](src/lib/recordings/config.ts)): the worker deletes older ones, and audio files no row names after an hour, at start and daily at 03:00 Budapest time (`purgeRecordings`). ElevenLabs keeps what it receives under its own retention (zero retention is for enterprise customers only). An upload button beside the mic takes an audio file (`RECORDING_EXTENSIONS`, at most 10 minutes and 10 MB) and sends it the same way. `/settings/recordings` lists the kept recordings with their field, source and transcript, plays them (`/api/recordings/[id]/audio`, range requests supported), transcribes one again (the new text is shown beside the first, which is never overwritten) and deletes one; both actions are in the audit log under `recordings`, without the text. The full recording is transcribed once at the end and then, if the "Correct with Claude" setting is on, corrected by Claude (`QUESTIONS_MODEL`: punctuation, misheard words, numbers as digits, nothing reworded) within 45 s and without a retry (`CORRECTION_TIMEOUT_MS`); past that, or on any Claude failure, the raw text is inserted with a "Not corrected" notice. While recording, the field is read-only, a waveform strip shows the input level, and, if the "Preview while speaking" setting allows it on this device ("Always", "Only on computers", which leaves it off where the primary pointer is coarse, as on phones and tablets, or "Never"), each stretch up to a pause is transcribed too and shown faintly at the cursor (raw Scribe; it never goes into the entry, though the AI log records it like every Scribe request); the final text replaces it at the cursor. Correction defaults to on, the preview to "Only on computers". Recording runs 600 ms past the stop tap (`STOP_TAIL_MS`). While recording, the screen is kept on (Screen Wake Lock, where the browser has it), and if the system mutes or ends the microphone the recording stops and is sent at once. A failed upload, including one that gets no answer within `FINAL_POST_TIMEOUT_MS`, keeps the recording in the browser for a retry; an empty recording or one over 10 MB is not kept. While a field is dictating (or holds a recording waiting for a retry), the entry form does not save, clear, apply a template, restore a draft, change the day or replace or remove an AI question, and the navigation shortcuts are off, since unmounting the field would lose the recording. The route has a 30/min rate limit and a 10 MB cap. Every Scribe request (preview and final) and every Claude correction is recorded in the AI log (`ai_calls`, browsable at `/settings/ai-log`; code in `src/lib/ai-log/`) with its transcript, audio length and size and cost; the audio itself is not. Without `ELEVENLABS_API_KEY` the fields are plain textareas. Why Scribe v2: `scripts/stt-compare/` measured it on 6 Hungarian recordings (5 min) at 2.3% WER, 1.1% with the Claude step, against 6.9–10.9% for chunked Scribe, Scribe v3, Speechmatics and OpenAI. Cost: `SCRIBE_CREDITS_PER_MINUTE` credits per minute of audio, twice that when the preview runs, against the plan's `SCRIBE_MONTHLY_CREDITS` a month (both in [src/lib/ai-log/pricing.ts](src/lib/ai-log/pricing.ts)); the per-minute figure is an estimate not yet confirmed against the ElevenLabs dashboard (issue #65).
- **Profile** — `/settings/profile`: a free-text bio, an AI-generated Q&A list, the user's own short facts (`user_profile_facts`) and the AI's notes about the user; answered items, facts and notes are injected into the questions prompt. The AI notes (`ai_profile_notes`, with an append-only event log in `ai_profile_note_events`) are written by the AI after a save of a recent entry (limits in [src/lib/ai-notes-config.ts](src/lib/ai-notes-config.ts)), shown on the profile page grouped by kind (value, situation, interest, asking tip) with their history and the entry each change came from. The user can move a note to their own facts (not an asking tip) or delete it: the AI is shown the 5 most recently deleted notes (`AI_NOTES_REJECTED_SHOWN`) and asked to avoid similar ones, and an operation that would write any deleted note again word for word (compared trimmed, lowercase, whitespace collapsed) is dropped in code. Deleted and moved notes stay on the page, read-only, under "Earlier notes" with their history. The profile questions are given the user's own facts as confirmed, not to be asked about. The "AI notes about you" switch in Settings (`ai_notes_enabled`, default on) stops new notes only; the existing ones stay and are still used. The profile is versioned per editing session (writes within `PROFILE_VERSION_WINDOW_MS`, 10 min, of the last change update the same version); a version an AI call used is frozen, and the next edit starts a new one. `/settings/profile/history` lists the versions read-only.
- **Intentions** — `/intentions`: short to-dos with an optional due date and a `Category:` prefix parsed from the text; statuses `open` / `done` / `dropped`; the home page lists open ones due today or earlier; the daily push appends `(N nyitott szándék mára)`. Category colours are hashed from the name and can be overridden in `/settings/categories`. Intentions are **hard-deleted** (no soft delete) and have no link to entries.
- **Edit history** — every save writes a new `entry_versions` row and updates `entries.current_version_id`. Old versions stay queryable; "rollback" is a pointer update.
- **Soft delete** — no `DELETE` statements on entries; `deleted_at` timestamps only. There is no restore UI.
- **Calendar** — month grid (Monday first, swipe to change month on touch) with mood-tinted days, the first emotion's emoji plus up to 3 emotion colour dots, and an amber band for summary-covered days; click a day to open/create that date's entry.
- **Search** — SQLite FTS5 over current-version entry text and tag display names (FTS5 syntax supported, 25 results, no paging). With an empty query the page is a paged list (25/page) filterable by date range and mood; those filters do not apply while a text query is present.
- **Stats** — totals, current/best streak, 30-day mood/energy averages, consistency percentage, 90-day mood/energy line charts (`getOverallStats` / `getDailyStats`). Daily entries only.
- **Tags & emotions** — two normalized dictionaries (lowercase unique `name`, free `display_name`, colour; emotions also have `emoji` and a per-entry position). Both are versioned per `entry_versions` row. Suggestion order is by live usage (non-deleted entries whose current version links the item); there is no stored counter — it is computed live. Admin page at `/settings/tags` (rename, recolour, delete; no merge).
- **Export** — JSON (full dump: every entry, soft-deleted ones included, with each version's tags, emotions and Q&A pairs; the tag and emotion dictionaries, templates, intentions and their category colours, the profile Q&A, facts and versions, the AI notes of every status with their events, the settings table (which holds the bio), push subscriptions without their keys, the audit log, and the AI calls' numbers (time, duration, provider, model, feature, outcome, tokens, audio length, cost and credits), without any prompt or reply text) and Markdown (current versions with YAML frontmatter). Each export is logged in `audit_log`. No import.
- **Auth** — Auth.js v5 passkey/WebAuthn with a database session, **7-day** cookie (httpOnly, secure in prod, sameSite=lax). There is no perimeter gate in front of it, so this is the whole defence. Only `ALLOWED_EMAIL` may sign in, and enrolling a new passkey needs the "Registration" toggle in Settings, which is **off** by default — except while no passkey exists at all, which always allows enrolling the first one, so a fresh install can be bootstrapped. There is **no** email magic-link fallback.
- **Sessions & passkeys** — `/settings/sessions` lists active sessions and registered authenticators with friendly device names derived from the user-agent at creation time; rename or revoke from there. The last passkey and the current session cannot be removed.
- **Inactivity timeout** — 30 minutes of no user input triggers a 60-second warning, then automatic sign-out (`InactivityTimer`).
- **PWA** — Serwist service worker (production builds only) with precache, runtime caching, and a `~/offline` fallback for navigations. Install from the browser to enable push on iOS ≥ 16.4.
- **Offline writes** — `POST /api/sync` is the single mutation endpoint used by the client for entries. The service worker uses Serwist's `BackgroundSyncQueue` (24 h retention) to retry failed POSTs; the app shell also `postMessage`s a `flush-pending` signal when `online` fires and keeps a `localStorage` fallback queue. Idempotency via a client-generated `client_id` (unique on `entry_versions`). Only entry writes are queued; other mutations fail offline.
- **Push notifications** — per device: a time zone picked from a searchable list of every zone the browser knows (the browser's own zone on subscribe), and a weekday and a weekend reminder time typed into 24-hour `HH:mm` text fields, any minute (both default to 21:00, `DEFAULT_NOTIFY_HOUR`). The worker process (`* * * * *`, `tick` in `src/worker/tick.ts`) checks every enabled subscription each minute. When the device's local clock matches the time for its calendar day (Saturday and Sunday take the weekend time, `reminderTimeFor` in `src/lib/reminder-rule.ts`), the journal day (`journalDayOf`) has no daily entry and the device has no record for that day yet, it sends a deterministic prompt picked from [data/prompts.json](data/prompts.json) (45 prompts per language, index-aligned so a given day asks the same question in either). The worker has no request to negotiate a language from, so it uses the setting, falling back to the language the device asked for when it subscribed. Each device's day has one row in `notifications_sent(subscription_id, date)`: when the reminder was sent, opened or dismissed, how many times it was postponed and until when. That row also blocks a second send. The reminder has two buttons, "Write" (opens `/`) and "In 1 hour" (`SNOOZE_MS`); a reminder may be postponed at most `SNOOZE_LIMIT` (3) times a day, and only while an hour later is still the same journal day (`canSnooze`). A postponed reminder is sent once when it comes due. The service worker reports what happened to `POST /api/push/reminder` with the device's push endpoint and the token the reminder carried: an HMAC of the device id and the day keyed with `AUTH_SECRET` (`reminderToken` in `src/lib/reminder-token.ts`), which replaces a session, since the session has often expired by the time a notification is tapped. Opening the reminder (or saving that day's entry) sends a `close` push so it is dismissed on every device; postponing closes it on the other devices; swiping it away is only recorded. A postponement the server does not take shows the reminder again without the "In 1 hour" button. `404`/`410` responses disable the subscription. Test and "preview today's prompt" buttons live on `/settings/devices`; neither carries a token, so neither touches the day's record.
- **Keyboard shortcuts** — `?` opens the reference; `h`/`c`/`s`/`t`/`d`/`p` jump to Today/Calendar/Search/Stats/Devices/Settings (disabled while typing and while a field is dictating); `Ctrl/⌘+Enter` submits the entry form. While writing, the AI question and dictation keys (replace, regenerate all, delete, edit, dictate) are listed in `ENTRY_SHORTCUTS` in `src/components/journal/entry-keys.ts` and in the `?` dialog.
- **Language** — English and Hungarian, switched from a card in Settings. Until it is switched once there is no stored choice and the language is negotiated from `Accept-Language`, so a fresh install speaks whatever the browser asks for. Dates follow it too: the format patterns are per-language, not one pattern with translated month names. The AI writes its questions and emotion suggestions in the same language, though **text already generated stays as it was** — the questions on past entries and the emotion names in the database are content, not interface, and are never rewritten.
- **Theme** — dark (default) / light toggle via `next-themes`, persisted to localStorage; system preference is not followed.
- **Audit log** — `audit_log` records auth (login/logout/register, passkey and session changes), entry create/update/delete/rollback, tag/emotion/template/profile/intention/settings changes, push subscription events, exports, and sign-in, push and dictation rate-limit breaches (the AI endpoints' limit writes no line). AI and dictation calls go to the AI log instead; older `ai.*` and `dictation.transcribe` lines stay in the table. Browsable with search and category filter at `/settings/audit-log`.

---

## Environment variables

Used and validated in [src/env.ts](src/env.ts) (server-only — there are no `NEXT_PUBLIC_*` vars; the VAPID public key is passed to the client via server props).

| Variable               | Required                              | Description                                                                    |
| ---------------------- | ------------------------------------- | ------------------------------------------------------------------------------ |
| `DATABASE_URL`         | no (default `file:./data/journal.db`) | SQLite path. In Docker it is `file:/data/journal.db`.                          |
| `AUTH_SECRET`          | yes                                   | Auth.js session secret — `openssl rand -base64 32`.                            |
| `AUTH_URL`             | prod                                  | Full origin, e.g. `https://naplo.csalex.dev`.                                  |
| `ALLOWED_EMAIL`        | yes                                   | The single email allowed to sign in.                                           |
| `VAPID_PUBLIC_KEY`     | yes                                   | From `pnpm vapid:generate`.                                                    |
| `VAPID_PRIVATE_KEY`    | yes                                   | From `pnpm vapid:generate` — secret.                                           |
| `VAPID_SUBJECT`        | yes                                   | `mailto:your@email.com`.                                                       |
| `ANTHROPIC_API_KEY`    | yes                                   | Anthropic API key for the `/api/ai/*` endpoints.                               |
| `ELEVENLABS_API_KEY`   | no                                    | ElevenLabs key for dictation (Speech to Text access only). Dictation is off without it. In production use a key of its own with a credit limit: the route caps the upload size, not the audio length, so the credit limit is the real cap on cost. |
| `R2_ACCESS_KEY_ID`     | prod                                  | Cloudflare R2 access key — consumed by Litestream (config in the infra repo).  |
| `R2_SECRET_ACCESS_KEY` | prod                                  | Cloudflare R2 secret key.                                                      |
| `SKIP_ENV_VALIDATION`  | optional                              | Set to `1` during builds (the Dockerfile and CI both do).                      |

---

## Architecture notes

- **App layout guard** — `src/app/(app)/layout.tsx` is the auth boundary. It calls `auth()` and redirects unauthenticated requests to `/sign-in?from=<the page>`, so sign-in returns there. `src/proxy.ts` only copies each page's path into a request header for this (a server component cannot read its URL); it checks nothing.
- **Mutations** — Server Actions (via `next-safe-action`'s `authActionClient`) for in-app forms; `POST /api/sync` is the single JSON endpoint used by the entry form and the service worker for offline replay. Both share Zod schemas from `src/lib/validation.ts`.
- **AI** — `src/lib/ai/anthropic.ts` holds the client and `src/lib/ai/model-config.ts` the model constant; the three route handlers under `src/app/api/ai/` build prompts, ask for JSON in a schema (structured outputs, `src/lib/ai/ask.ts`), validate it with Zod, and log each call through `src/lib/ai-log/`.
- **DB client** — `better-sqlite3` with `journal_mode = WAL` and `foreign_keys = ON`. Drizzle migrations run on each process start (web and worker), one process at a time under a lock file next to the database (`withMigrationLock` in `src/db/migration-lock.ts`). FTS5 tables and triggers are hand-written in `drizzle/0001_fts5_setup.sql`.
- **Time zones** — `src/lib/date.ts` defines `APP_TZ = Europe/Budapest`, used by intentions, the worker, and AI dates; the home/calendar pages use server-local time and stats use UTC. Tracked as an issue.
- **Worker** — `src/worker/index.ts` is bundled at image-build time by esbuild into a single CJS file at `dist/worker/index.js` and run as a separate container. It only depends on `src/db/`, `src/lib/`, and `src/env.ts` — never on `src/app/`.
- **PWA service worker** — `src/app/sw.ts`. Precaches the build, uses Serwist's `defaultCache` for runtime GETs, intercepts `POST /api/sync`, and handles `push` / `notificationclick` events (including the `close` push type).

---

## Deployment

Production runs as Docker containers (web, worker, Litestream) on a VPS behind Traefik. Since commit `83db7fe` the compose file, `litestream.yml`, and the deploy job live in the central infra repository — this repo only builds and publishes the image.

What stays here:

- **Auth is the only perimeter.** There is no Cloudflare Access or other gate in front of the app: `naplo.csalex.dev` is publicly reachable and the passkey is what protects it. Since this repository is public, `ALLOWED_EMAIL` is not a secret either — it is the author of every commit here — so the registration toggle is the thing to keep closed.
- **Cloudflare R2** — bucket `journal-backup` with an Object Read & Write API token, used by Litestream (configured in the infra repo).
- **First sign-in** — a journal with no passkey registered always allows enrolling one, so a fresh deploy can be signed into without touching the database. After that, adding a device needs Settings → Registration switched on, and switched back off.
- **Health check** — `GET /api/health` → `{"ok":true}`.
- **Worker healthcheck** — the worker opens no port. After every tick that finishes it writes the time to `/tmp/journal-worker.heartbeat`, so the container is healthy while that file is younger than three minutes: `find /tmp/journal-worker.heartbeat -mmin -3 | grep -q .` (busybox, no Node start). A crashed or stuck tick stops the writes. The first tick runs within a minute of start, so give the check a `start_period` of at least 90s.

---

## CI/CD pipeline

[.github/workflows/ci.yml](.github/workflows/ci.yml) runs on every push and PR to `main`:

1. **ci** (`ubuntu-latest`) — `pnpm install --frozen-lockfile`, `pnpm lint`, [scripts/check-page-guards.sh](scripts/check-page-guards.sh) (every page under `src/app/(app)` calls `requirePageSession()`), `pnpm typecheck`, `pnpm build` (with `SKIP_ENV_VALIDATION=1`).
2. **docker** — builds [docker/Dockerfile](docker/Dockerfile) with Buildx and runs [scripts/smoke-image.sh](scripts/smoke-image.sh) on the result: the web container must answer `/api/health` and return a seeded entry to an RSC request only when it carries a session, and the worker container must boot and still run ten seconds later. On a push to `main` it then pushes `ghcr.io/<owner>/journal:latest` plus a `sha-<commit>` tag, so an image that fails the smoke test never reaches the server. Uses a `:buildcache` registry cache.

Deployment of the published image is handled by the infra repo. [.github/dependabot.yml](.github/dependabot.yml) checks weekly: npm minor and patch updates arrive in grouped PRs (dev / prod), each major update in a PR of its own, and GitHub Actions updates in one group. Actions are pinned to commit SHAs with the version in a comment, which Dependabot updates together.

---

## Docker image

[docker/Dockerfile](docker/Dockerfile) — a shared `pnpm` base stage that installs the pnpm version pinned in `packageManager` (Node 26 ships without corepack), then three stages on `node:26-alpine`. `deps` installs with `node-linker=hoisted` so `better-sqlite3` native bindings resolve at a flat path. `builder` runs `pnpm build` (Next.js standalone output) and bundles the worker with esbuild into `dist/worker/index.js`, externalizing `better-sqlite3` (native) and `node-cron` (its ESM build needs `import.meta.url`). `runner` copies the standalone output, worker bundle, `drizzle/` migrations, and those external module trees; runs as the `node` user; exposes 3000. The same image serves both the web (`next start`) and worker (`node dist/worker/index.js`) containers.

---

## Backup & restore

Continuous backup is via Litestream replicating `/data/journal.db` to the `journal-backup` R2 bucket under path `journal`. The kept dictation audio in `/data/audio/` is not backed up and not in the export: it lives 30 days and only serves checking a transcript.

### Restore drill (run monthly)

```bash
# 1. Download the latest snapshot from R2
docker run --rm \
  -e LITESTREAM_ACCESS_KEY_ID=$R2_ACCESS_KEY_ID \
  -e LITESTREAM_SECRET_ACCESS_KEY=$R2_SECRET_ACCESS_KEY \
  -v /tmp:/tmp \
  litestream/litestream restore \
  -o /tmp/restored.db \
  s3://journal-backup/journal

# 2. Verify row counts match production
sqlite3 /tmp/restored.db "SELECT COUNT(*) FROM entries; SELECT COUNT(*) FROM entry_versions;"
# compare with the same query against /data/journal.db inside the running web container
```

If counts diverge, treat it as a production incident — untested backup = no backup.

**Secondary backup**: in-app JSON export from Settings → _Export data_ → _Export JSON_. Store in a password manager or encrypted drive. Also back up the VAPID keys.

---

## Project layout

```
src/
├── app/
│   ├── (app)/            # Authenticated routes (layout.tsx is the auth guard)
│   │   ├── page.tsx                Today (single-day view + gap banner + today's intentions)
│   │   ├── calendar/page.tsx
│   │   ├── entry/[id]/page.tsx
│   │   ├── entry/[id]/history/page.tsx
│   │   ├── intentions/page.tsx
│   │   ├── search/page.tsx
│   │   ├── stats/page.tsx
│   │   ├── summary/new/page.tsx    Summary entry for a period
│   │   └── settings/
│   │       ├── page.tsx            Theme, templates, AI settings, registration, export
│   │       ├── ai-log/page.tsx     AI calls (ai_calls) with cost per month
│   │       ├── audit-log/page.tsx
│   │       ├── categories/page.tsx Intention category colours
│   │       ├── devices/page.tsx    Push subscriptions
│   │       ├── profile/page.tsx    Bio + AI profile Q&A
│   │       ├── profile/history/page.tsx  Read-only profile versions
│   │       ├── recordings/page.tsx Kept dictation audio: playback, re-transcription, delete
│   │       ├── sessions/page.tsx   Sessions & passkeys
│   │       └── tags/page.tsx       Tags & emotions admin
│   ├── (auth)/sign-in/   # Passkey sign-in
│   ├── api/
│   │   ├── ai/{questions,emotions,profile-questions}/   Anthropic-backed endpoints
│   │   ├── auth/[...nextauth]/     Auth.js handler
│   │   ├── health/                 Liveness for Docker healthcheck
│   │   ├── sync/                   Offline-replay mutation endpoint
│   │   ├── transcribe/             Dictation: audio → Scribe v2 (+ Claude correction)
│   │   ├── recordings/[id]/audio/  A kept recording's audio (range requests)
│   │   └── push/{subscribe,unsubscribe,reminder}/   Device subscriptions; reminder events (token-authenticated)
│   ├── ~offline/         PWA fallback
│   └── sw.ts             Service worker (Serwist)
├── actions/              Server Actions (entries, intentions, tags, emotions, templates, profile, settings, …)
├── components/{ui,journal,settings,profile}/
├── db/{schema.ts,client.ts,queries/}
├── lib/{auth,push,validation,entry-utils,intentions,color,date,text,summary-config,offline,user-agent,safe-action,utils}.ts
├── lib/ai/{anthropic,history-config}.ts
├── lib/dictation/        Scribe client, config, pause detector, cursor insertion, the field's preview split, lock and caret rules (field.ts), recording limit, level and corner helpers
├── lib/recordings/       Kept dictation audio: limits, file store and 30-day purge, transcription of a stored file
├── worker/{index,tick}.ts  node-cron entry point (bundled by esbuild for prod) + one minute's sends (tick); also the daily recordings purge
└── env.ts
drizzle/                  Generated migrations + hand-written FTS5 setup (0001_fts5_setup.sql)
data/prompts.json         Rotating notification prompts
docker/Dockerfile
.github/{workflows/ci.yml,dependabot.yml}
task.md                   Original build specification (historical; the app has since grown past it)
```
