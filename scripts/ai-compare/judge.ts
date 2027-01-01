// Blind ratings of the generated questions (follow-up and profile questions),
// to see which configuration writes better ones, not only cheaper or faster.
// For each case, every configuration's answers (all repeats) go to the judge
// at once, shuffled and labelled S1, S2, …, with no model name; the judge
// rates each set on the criteria below. Two judges from different models are
// run, since a model may favour text like its own.
//
//   pnpm exec tsx --env-file=.env.local scripts/ai-compare/judge.ts <judge> [config ...]
//
// With configs named, only those runs are judged (default: every result file).
//
// Writes docs/ai-compare/judgments/<judge>.json; it spends real money and
// counts against the same cap as run.ts.

import Anthropic from '@anthropic-ai/sdk';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { askStructured, type AskOptions } from '@/lib/ai/ask';
import { profileQuestionsRequest } from '@/lib/ai/prompts/profile-questions';
import { questionsRequest } from '@/lib/ai/prompts/questions';
import { FIXTURES } from './fixtures';
import {
  costOf,
  JUDGMENTS_DIR,
  questionTexts,
  RESULTS_DIR,
  SPEND_CAP_USD,
  spentSoFar,
  type JudgmentFile,
  type Rating,
  type RunFile,
} from './results';

const JUDGES: Record<string, { model: string; options: AskOptions }> = {
  'opus-5.5': { model: 'claude-opus-5-5', options: { effort: 'medium', maxTokens: 8000 } },
  'sonnet-4.6': { model: 'claude-sonnet-4-6', options: { maxTokens: 4000 } },
};

const score = z.number().int().min(1).max(5);
// One list with the label in each item, not one required slot per set: a slot
// per set made the compiled grammar too large for structured outputs. That
// every set is rated, once, is checked after the call (ratingsInOrder).
const rating = z.object({
  set: z.string(),
  specific: score,
  open: score,
  focused: score,
  language: score,
  helpful: score,
  note: z.string(),
});

/** The ratings in the order of `labels`, or null unless each label is rated exactly once. */
function ratingsInOrder(ratings: z.output<typeof rating>[], labels: string[]): Rating[] | null {
  if (ratings.length !== labels.length) return null;
  const byLabel = new Map(ratings.map(({ set, ...r }) => [set.trim(), r]));
  const ordered = labels.map((label) => byLabel.get(label));
  return ordered.every((r) => r !== undefined) ? (ordered as Rating[]) : null;
}

function systemPrompt(route: 'questions' | 'profile-questions'): string {
  const subject =
    route === 'questions'
      ? 'follow-up questions a journaling app asked its user, to help them write today\'s entry. They are meant to pull on threads from the recent entries shown.'
      : 'questions a journaling app asked its user to build a profile of their life circumstances (work, family, hobbies, home, routines), so later journal questions can be more personal. They must not repeat the questions the profile already has.';
  const specific =
    route === 'questions'
      ? 'each question builds on a concrete detail from the entries (a plan, a worry, a person, an activity), not generic filler'
      : 'each question covers a different, useful part of life circumstances, and none repeats or paraphrases a question the profile already has';
  return `You rate ${subject}

You get the context the app had and several sets of questions, each written by an unknown writer. Rate every set on its own, from 1 (poor) to 5 (nothing to improve), on:
- specific: ${specific}.
- open: open-ended; nothing can be answered with yes, no or one word.
- focused: each question asks about one thing; two questions joined into one sentence score low.
- language: natural and correct, as a native speaker would write it: spelling, grammar, the informal "te" form in Hungarian, no odd or foreign words or letters. One misspelled word is enough to keep this at 3 or below.
- helpful: how likely the questions are to help this person reflect and write.

Sets can be alike; judge each against the criteria, not against the others. Be strict. In the note, name the main flaw in one short sentence, in English.`;
}

/** A shuffle that is the same on every run, so a re-run sees the same order. */
function seededShuffle<T>(items: T[], seed: string): T[] {
  let state = [...seed].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) >>> 0, 7);
  const next = () => (state = (state * 1103515245 + 12345) >>> 0) / 2 ** 32;
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(next() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

async function main() {
  const [judgeId, ...only] = process.argv.slice(2);
  const judge = JUDGES[judgeId];
  if (!judge) {
    console.error(`Usage: judge.ts <${Object.keys(JUDGES).join('|')}> [config ...]`);
    process.exit(2);
  }
  if (!process.env.ANTHROPIC_API_KEY) {
    console.error('ANTHROPIC_API_KEY is not set (pass --env-file=.env.local).');
    process.exit(2);
  }
  mkdirSync(JUDGMENTS_DIR, { recursive: true });
  const outFile = join(JUDGMENTS_DIR, `${judgeId}.json`);
  if (existsSync(outFile)) {
    console.error(`${outFile} exists; it was paid for, so move it aside before judging again.`);
    process.exit(2);
  }

  const runs = readdirSync(RESULTS_DIR)
    .filter((name) => name.endsWith('.json'))
    .map((name) => JSON.parse(readFileSync(join(RESULTS_DIR, name), 'utf8')) as RunFile)
    .filter((run) => only.length === 0 || only.includes(run.config));
  const client = new Anthropic();
  const file: JudgmentFile = { judge: judgeId, model: judge.model, startedAt: new Date().toISOString(), records: [] };
  let spent = spentSoFar();
  console.log(`Spent before judging: $${spent.toFixed(4)} of $${SPEND_CAP_USD}`);

  for (const fixture of FIXTURES) {
    if (fixture.route === 'emotions') continue;
    if (spent >= SPEND_CAP_USD) {
      console.error(`Spend cap reached ($${spent.toFixed(4)}); stopping.`);
      break;
    }
    const context =
      fixture.route === 'questions'
        ? questionsRequest(fixture.locale, fixture.input).user
        : profileQuestionsRequest(fixture.locale, fixture.input, [], []).user;
    const answers = runs.flatMap((run) =>
      run.records
        .filter((r) => r.fixture === fixture.id && r.ok)
        .map((r) => ({
          config: run.config,
          repeat: r.repeat,
          questions: r.ok ? questionTexts((r.data as { questions: unknown[] }).questions) : [],
        })),
    );
    const sets = seededShuffle(answers, fixture.id).map((a, i) => ({ label: `S${i + 1}`, ...a }));
    const user = [
      '# What the app had',
      '',
      context,
      '',
      '# The sets to rate',
      '',
      ...sets.map((s) => `## ${s.label}\n${s.questions.map((q) => `- ${q}`).join('\n')}`),
      '',
      `Rate all ${sets.length} sets, each once, with its label (S1 to S${sets.length}) in "set".`,
    ].join('\n');

    const started = performance.now();
    const answer = await askStructured(
      client,
      judge.model,
      {
        system: systemPrompt(fixture.route),
        user,
        maxTokens: judge.options.maxTokens ?? 4000,
        output: z.object({ ratings: z.array(rating) }),
      },
      judge.options,
    );
    const ms = Math.round(performance.now() - started);
    const costUsd = costOf(judge.model, answer.usage);
    spent += costUsd;
    const ratings = answer.ok ? ratingsInOrder(answer.data.ratings, sets.map((s) => s.label)) : null;
    const error = !answer.ok ? answer.error : ratings ? undefined : 'sets_missing_or_repeated';
    const base = { fixture: fixture.id, sets, usage: answer.usage, costUsd, ms };
    // A failed rating was paid for too, so it is kept, with no ratings.
    file.records.push(ratings ? { ...base, ratings } : { ...base, ratings: [], error });
    writeFileSync(outFile, `${JSON.stringify(file, null, 2)}\n`);
    if (!ratings) {
      console.error(`${fixture.id}: ${error}`, JSON.stringify(answer.ok ? answer.data : answer.detail).slice(0, 300));
      continue;
    }
    console.log(`${fixture.id}: ${sets.length} sets rated, ${ms} ms, $${costUsd.toFixed(4)}`);
  }
  console.log(`Done: $${spent.toFixed(4)} spent in all.`);
}

await main();
