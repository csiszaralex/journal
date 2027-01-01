# AI model comparison, 2026-12-11

Which model and request form the three AI routes (questions, emotions, profile questions) should use.
`report.md` holds every number and every answer; this file says how it was made and what it shows.

## How it was made

`scripts/ai-compare/run.ts` sends the app's own requests (`src/lib/ai/prompts/*`) built from invented
inputs (`scripts/ai-compare/fixtures.ts`: 8 question, 8 emotion and 4 profile-question cases, 18 in Hungarian
and 2 in English), twice each, to one configuration, and stores every answer with its token counts, time and
cost in `results/<config>.json`. `scripts/ai-compare/report.ts` turns the result files into `report.md`.

`scripts/ai-compare/judge.ts` then rates the question sets blind (see "Is the question itself better?").

```sh
pnpm exec tsx --env-file=.env.local scripts/ai-compare/run.ts <config> 2   # spends money, capped at $5 in all
pnpm exec tsx --env-file=.env.local scripts/ai-compare/judge.ts <judge>    # spends money, same cap
pnpm exec tsx scripts/ai-compare/report.ts
```

The `app` config sends what the app sends (`src/lib/ai/model-config.ts`), so after a change to the model, its
settings or the prompts, re-running it (and the judges) shows the effect against the stored runs.

- `results/sonnet-4.6-tool.json` is the app as it was: one forced tool call in strict mode. It was run before
  the move to structured outputs, which removed that request form, so it cannot be re-run.
- `results/superseded/` keeps a run replaced by a later one of the same config. The Sonnet 5.5 low run there
  predates the cache fields in the usage record, so its recorded cost is too low; it counts against the cap but
  is not in the report.
- Spent in all: $1.77 of the $5 cap (the sum of `costUsd` over every result and judgment file, superseded
  included): $1.03 on answers, $0.75 on ratings.

## What it shows

### The request form changes cost, hardly the answers

Sonnet 4.6, forced tool against structured outputs, same prompts minus the "answer through the tool" line:

- Cost per call fell from $0.0058 to $0.0037: about 520 fewer prompt tokens (no tool definition) and 30 fewer
  output tokens on average (no tool-call wrapper).
- Questions and profile questions moved no further than sampling noise does (word overlap against the old form
  0.27 and 0.28; between two runs of one form 0.30 to 0.35).
- Emotions moved more (0.61 against 0.81 to 0.91 within a form): other words, no better or worse ones. The tool
  form gave two words that are not emotions ("izgalmas", "gyomorgörcs"); the JSON form chose the generic
  "szomorú" the prompt discourages, twice.

### Model against model

| | Sonnet 4.6 | Sonnet 5.5 low | Sonnet 5.5 medium | Opus 5.5 |
|---|---|---|---|---|
| Median time | 2.6 s | 1.6 s | 1.6 s | 2.4 s |
| Slowest call | 7.0 s | 3.3 s | 3.8 s | 4.2 s |
| Cost per call, no cache hit | $0.0037 | $0.0039 | $0.0040 | $0.0080 |
| Dash inside a question (questions route) | 47 % | 0 % | 0 % | 0 % |
| Hungarian errors found | 3 | 6 | 2 | 0 |

Sonnet 4.6 is the structured-outputs run. "No cache hit" prices every cached prompt token as a fresh cache
write: the run sent calls seconds apart and read the cache, which the app, with calls minutes apart, mostly will
not. Sonnet 5.5 and Opus 5.5 cache a prompt prefix from 512 tokens; Sonnet 4.6 only from 1024, which the
cached part of these prompts does not reach (0 % cached in both Sonnet 4.6 runs).

Hungarian errors were found by reading every word that occurs in only one answer across all configurations, then
searching each configuration for the suspects. They are misspelled or wrong-person words:

- Sonnet 4.6 forced tool: "munkarendед" (Cyrillic letters), "hobbijaaid".
- Sonnet 4.6 structured: "megírta" (third person to the user), "hobbijaink", "hobbijaim".
- Sonnet 5.5 low: "ddőlt", "ddönti", "lekötzi", "párodddal", "esténk", "Bencééknél".
- Sonnet 5.5 medium: "ddőlt", "párodddal".
- Opus 5.5: none.

This catches misspellings, not grammar built from real words, so the counts are a floor.

Other differences:

- The newer models write longer questions (112 to 115 characters against 97), mostly two asks joined by
  ", és": 27 to 31 of the 34 Hungarian follow-up questions, against 6 to 10 on Sonnet 4.6.
- On an English entry in the Hungarian app, Sonnet 5.5 medium and Opus 5.5 suggest English emotions in both
  runs, as the prompt's soft language rule asks; Sonnet 4.6 and Sonnet 5.5 low answer in Hungarian.
- Thinking was rare: 1 of 40 calls on Sonnet 5.5 low, 2 on medium, 5 on Opus 5.5. It still counts against
  `max_tokens`: one Sonnet 5.5 emotion suggestion used 410 tokens, against the route's answer budget of 256.

## Decision: Opus 5.5, one ask per question

Opus 5.5 was the only model with no Hungarian error found, and it is faster than Sonnet 4.6. It costs about
twice as much per call; at an assumed ten AI calls a day (the live volume could not be measured) that is about
$2.40 a month instead of $1.10.

The newer models joined two asks into one question ("…, és …?") in most follow-up questions, so the question
prompts got a rule: one thing per question, two threads make two questions. With it (the `app` config: Opus 5.5
at medium effort, the rule in place), joined questions fell from 28 to 4 of 34 follow-up questions and from 10
to 0 of 30 profile questions, questions shortened from 112 to 90 characters on average, and the answers had no
Hungarian error and no dash. The app gives the model 2048 tokens to think on top of each answer budget; the
largest call of the run used 488 in all.

## Is the question itself better?

`judge.ts` gave each judge, per case, all twelve question sets for it (six configurations, two runs each),
shuffled and labelled S1 to S12 with no model name, with the context the app had, and had it rate each set 1 to
5 on five criteria: built on a concrete detail, open-ended, one thing per question, natural and correct
language, helpful. Two judges from different models rated, since a model may favour text like its own. Overall
is the mean of the five criteria over the 24 sets of each configuration (`report.md` has each criterion):

| Config | Judge Opus 5.5 | Judge Sonnet 4.6 |
|---|---|---|
| Sonnet 4.6, forced tool | 3.08 | 3.51 |
| Sonnet 4.6, structured | 3.02 | 3.43 |
| Sonnet 5.5 low | 3.54 | 3.71 |
| Sonnet 5.5 medium | 3.68 | 3.72 |
| Opus 5.5 | 3.96 | 3.74 |
| Opus 5.5 with the one-ask rule (`app`) | 4.50 | 4.35 |

- Both judges rank the app's new setup first and the old Sonnet 4.6 setup last. They agree moderately on single
  sets (Pearson r 0.60 over the 144 sets).
- The Sonnet 4.6 judge, which wrote none of the newer answers, puts the three newer models close together; only
  the Opus judge puts Opus 5.5 clearly ahead of Sonnet 5.5, which may be its own bias.
- Sonnet 4.6 lost most on open-endedness (2.1 to 3.0 against 3.8 to 4.7): its questions are often yes/no
  ("Sikerült…?").
- The one-ask rule moved "focused" from 2.6 to 4.5 (Opus judge) and 2.5 to 4.3 (Sonnet judge), and "helpful"
  with it, from 3.6 to 4.1 and 4.2. "Focused" is the criterion the rule aims at, so its rise is expected; the
  rise in "helpful" is the part that says the questions got better.

## 2027-01-01: Opus 5.6 replaces Opus 5.5

Opus 5.6 came out at Opus 5.5's prices. Both ran the app's current prompts with the app's settings
(`run.ts app 2` and `run.ts opus-5.6-app 2`, 40 calls each, every one answered), and both judges rated only
these two configurations (`judge.ts <judge> app opus-5.6-app`: four sets per case, so the scores cannot be set
beside the table above). The 2026-12-11 `app` run and both earlier judgment files are in `results/superseded/`.

| | Opus 5.5 (`app`) | Opus 5.6 (`opus-5.6-app`) |
|---|---|---|
| Cost of the 40 calls | $0.2261 | $0.1865 |
| Median / 90th percentile time | 2836 / 5791 ms | 1996 / 2977 ms |
| Output tokens, thinking included | 6688 | 4628 |
| Judge Sonnet 4.6 (overall, 24 sets each) | 4.32 | 4.62 |
| Judge Opus 5.5 (overall, 24 sets each) | 4.23 | 4.53 |

Opus 5.6 is cheaper, faster and rated higher by both judges, the Opus 5.5 judge included, which would favour
its own text if anything. The app moved to it. Its largest call used 252 output tokens in all, well inside the
2048-token thinking allowance. Opus 5.6 can end a structured answer with `schema_enforcement_failed`; the app
logs that as `schema_failed`.
