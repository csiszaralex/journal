// Sends the app's own AI requests, built from invented inputs (fixtures.ts),
// to one model configuration, and writes every answer with its tokens, cost
// and time to docs/ai-compare/results/<config>.json for report.ts.
//
//   pnpm exec tsx --env-file=.env.local scripts/ai-compare/run.ts <config> [repeats]
//
// It spends real money: a run stops once all result and judgment files together reach
// SPEND_CAP_USD.
//
// results/sonnet-4.6-tool.json was made before the app moved to structured
// outputs, when every request went out as one forced tool call in strict mode;
// that transport is gone, so the file is kept as the baseline, not re-run.

import Anthropic from '@anthropic-ai/sdk';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { askStructured, type AiAnswer, type AiRequest, type AskOptions } from '@/lib/ai/ask';
import { askOptionsFor, QUESTIONS_MODEL } from '@/lib/ai/model-config';
import { emotionsRequest } from '@/lib/ai/prompts/emotions';
import { profileQuestionsRequest } from '@/lib/ai/prompts/profile-questions';
import { questionsRequest } from '@/lib/ai/prompts/questions';
import { FIXTURES, type Fixture } from './fixtures';
import { costOf, RESULTS_DIR, SPEND_CAP_USD, spentSoFar, SUPERSEDED_DIR, type RunFile } from './results';

/** `'app'`: the settings the app sends each request with (askOptionsFor). */
type Config = { model: string; options: AskOptions | 'app'; note: string };

/** Room for thinking as well as the answer: a thinking model spends
 *  `max_tokens` on both, and the app's limits were sized for the answer alone. */
const THINKING_MAX_TOKENS = 4096;

const CONFIGS: Record<string, Config> = {
  'sonnet-4.6-json': {
    model: 'claude-sonnet-4-6',
    options: {},
    note: 'The app after the move to structured outputs, on the same model.',
  },
  'sonnet-5.5-low': {
    model: 'claude-sonnet-5-5',
    options: { effort: 'low', maxTokens: THINKING_MAX_TOKENS },
    note: 'Adaptive thinking (the default) at low effort.',
  },
  'sonnet-5.5-medium': {
    model: 'claude-sonnet-5-5',
    options: { effort: 'medium', maxTokens: THINKING_MAX_TOKENS },
    note: 'Adaptive thinking (the default) at medium effort.',
  },
  'opus-5.5': {
    model: 'claude-opus-5-5',
    options: { maxTokens: THINKING_MAX_TOKENS },
    note: 'Adaptive thinking at the default effort (medium).',
  },
  'opus-5.6-app': {
    model: 'claude-opus-5-6',
    options: 'app',
    note: 'Opus 5.6 with the settings the app sends (askOptionsFor), to weigh the move from Opus 5.5.',
  },
  app: {
    model: QUESTIONS_MODEL,
    options: 'app',
    note: 'The app as configured (src/lib/ai/model-config.ts), with the one-ask rule in the question prompts.',
  },
};

function requestFor(fixture: Fixture): AiRequest {
  switch (fixture.route) {
    case 'questions':
      return questionsRequest(fixture.locale, fixture.input);
    case 'emotions':
      return emotionsRequest(fixture.locale, fixture.input);
    case 'profile-questions':
      return profileQuestionsRequest(fixture.locale, fixture.input, [], []);
  }
}

async function main() {
  const [configId, repeatsArg = '1'] = process.argv.slice(2);
  const config = CONFIGS[configId];
  const repeats = Number(repeatsArg);
  if (!config || !Number.isInteger(repeats) || repeats < 1) {
    console.error(`Usage: run.ts <${Object.keys(CONFIGS).join('|')}> [repeats]`);
    process.exit(2);
  }
  if (!process.env.ANTHROPIC_API_KEY) {
    console.error('ANTHROPIC_API_KEY is not set (pass --env-file=.env.local).');
    process.exit(2);
  }
  mkdirSync(SUPERSEDED_DIR, { recursive: true });
  // A re-run replaces this config's results in the report, but the earlier
  // run was paid for: it is kept aside, and still counts against the cap.
  const resultFile = join(RESULTS_DIR, `${configId}.json`);
  if (existsSync(resultFile)) {
    const earlier = JSON.parse(readFileSync(resultFile, 'utf8')) as RunFile;
    renameSync(resultFile, join(SUPERSEDED_DIR, `${configId}.${earlier.startedAt.replace(/[:.]/g, '-')}.json`));
  }

  const client = new Anthropic();
  const run: RunFile = {
    config: configId,
    startedAt: new Date().toISOString(),
    model: config.model,
    options: config.options,
    note: config.note,
    records: [],
  };
  const save = () => writeFileSync(resultFile, `${JSON.stringify(run, null, 2)}\n`);
  let spent = spentSoFar();
  console.log(`Spent before this run: $${spent.toFixed(4)} of $${SPEND_CAP_USD}`);

  calls: for (let repeat = 1; repeat <= repeats; repeat++) {
    for (const fixture of FIXTURES) {
      if (spent >= SPEND_CAP_USD) {
        console.error(`Spend cap reached ($${spent.toFixed(4)}); stopping.`);
        break calls;
      }
      const base = { fixture: fixture.id, route: fixture.route, locale: fixture.locale, repeat };
      const started = performance.now();
      let answer: AiAnswer<AiRequest['output']>;
      try {
        const request = requestFor(fixture);
        const options = config.options === 'app' ? askOptionsFor(request) : config.options;
        answer = await askStructured(client, config.model, request, options);
      } catch (err) {
        // A refused call is not billed; it is recorded and the run goes on.
        const message = err instanceof Error ? err.message : String(err);
        run.records.push({
          ...base,
          ms: Math.round(performance.now() - started),
          costUsd: 0,
          usage: { input_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0, output_tokens: 0, thinking_tokens: null },
          stopReason: null,
          ok: false,
          error: 'exception',
          detail: message,
        });
        save();
        console.log(`${fixture.id} #${repeat}: exception ${message}`);
        continue;
      }
      const ms = Math.round(performance.now() - started);
      const costUsd = costOf(config.model, answer.usage);
      spent += costUsd;
      const measured = { ...base, ms, costUsd, usage: answer.usage, stopReason: answer.stopReason };
      run.records.push(
        answer.ok
          ? { ...measured, ok: true, data: answer.data }
          : { ...measured, ok: false, error: answer.error, detail: answer.detail },
      );
      // Saved after every call, so a stopped run keeps what it paid for.
      save();
      const u = answer.usage;
      console.log(
        `${fixture.id} #${repeat}: ${answer.ok ? 'ok' : answer.error} in ${u.input_tokens} (cache read ${u.cache_read_input_tokens}, written ${u.cache_creation_input_tokens}) out ${u.output_tokens} (thinking ${u.thinking_tokens ?? '-'}), ${ms} ms, $${costUsd.toFixed(4)}`,
      );
    }
  }
  const own = run.records.reduce((sum, r) => sum + r.costUsd, 0);
  console.log(`Done: ${run.records.length} calls, $${own.toFixed(4)} this run, $${spent.toFixed(4)} in all.`);
}

await main();
