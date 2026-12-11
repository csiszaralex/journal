// The result files run.ts and judge.ts write and report.ts reads, and what
// they have cost.

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { AiAnswer, AiRequest, AskOptions } from '@/lib/ai/ask';
import type { Fixture } from './fixtures';

export const RESULTS_DIR = 'docs/ai-compare/results';

/** Runs replaced by a later one of the same config: still counted as spent,
 *  left out of the report. */
export const SUPERSEDED_DIR = `${RESULTS_DIR}/superseded`;

/** judge.ts's blind ratings of the answers, one file per judge. */
export const JUDGMENTS_DIR = 'docs/ai-compare/judgments';

/** What judge.ts rates each set of questions on, 1 to 5. */
export const CRITERIA = ['specific', 'open', 'focused', 'language', 'helpful'] as const;

export type Rating = Record<(typeof CRITERIA)[number], number> & { note: string };

export type JudgmentRecord = {
  fixture: string;
  /** What each label stood for. */
  sets: { label: string; config: string; repeat: number; questions: string[] }[];
  /** In the order of `sets`; empty when the call failed. */
  ratings: Rating[];
  error?: string;
  usage: Usage;
  costUsd: number;
  ms: number;
};

export type JudgmentFile = { judge: string; model: string; startedAt: string; records: JudgmentRecord[] };

/** The most all runs and judgments together may spend, in USD. */
export const SPEND_CAP_USD = 5;

/**
 * What every result and judgment file records as spent, superseded runs
 * included; `except` (a path) is left out, for the file about to be replaced.
 */
export function spentSoFar(except?: string): number {
  let total = 0;
  for (const dir of [RESULTS_DIR, SUPERSEDED_DIR, JUDGMENTS_DIR]) {
    if (!existsSync(dir)) continue;
    for (const name of readdirSync(dir)) {
      const path = join(dir, name);
      if (!name.endsWith('.json') || path === except) continue;
      const file = JSON.parse(readFileSync(path, 'utf8')) as { records: { costUsd: number }[] };
      total += file.records.reduce((sum, r) => sum + r.costUsd, 0);
    }
  }
  return total;
}

/**
 * Every token count a response reports. The baseline file predates the cache
 * fields; its prompts were all under Sonnet 4.6's 1024-token cache minimum,
 * and its input counts are the same on every repeat, so nothing was cached.
 */
export type Usage = Omit<AiAnswer<AiRequest['output']>['usage'], 'cache_read_input_tokens' | 'cache_creation_input_tokens'> &
  Partial<Pick<AiAnswer<AiRequest['output']>['usage'], 'cache_read_input_tokens' | 'cache_creation_input_tokens'>>;

/** USD per million tokens, the published prices on 2026-12-11; cache writes
 *  at the 5-minute rate, which is what `cache_control: ephemeral` buys. */
const PRICES: Record<string, { input: number; cacheWrite: number; cacheRead: number; output: number }> = {
  'claude-sonnet-4-6': { input: 3, cacheWrite: 3.75, cacheRead: 0.3, output: 15 },
  'claude-sonnet-5-5': { input: 2, cacheWrite: 2.5, cacheRead: 0.1, output: 10 },
  'claude-opus-5-5': { input: 4, cacheWrite: 5, cacheRead: 0.2, output: 20 },
};

function priceOf(model: string) {
  const price = PRICES[model];
  if (!price) throw new Error(`No price for ${model}`);
  return price;
}

/** What the call cost, as billed. */
export function costOf(model: string, usage: Usage): number {
  const p = priceOf(model);
  const read = usage.cache_read_input_tokens ?? 0;
  const written = usage.cache_creation_input_tokens ?? 0;
  return (
    (usage.input_tokens * p.input + written * p.cacheWrite + read * p.cacheRead + usage.output_tokens * p.output) /
    1_000_000
  );
}

/**
 * What the call would cost if its cached prompt had to be written afresh, as
 * it is in the app whenever the last call was more than five minutes ago. The
 * comparison sends calls seconds apart, so it reads the cache far more often
 * than the app does.
 */
export function costWithoutCacheHit(model: string, usage: Usage): number {
  const read = usage.cache_read_input_tokens ?? 0;
  return costOf(model, {
    ...usage,
    cache_read_input_tokens: 0,
    cache_creation_input_tokens: (usage.cache_creation_input_tokens ?? 0) + read,
  });
}

export type RunRecord = {
  fixture: string;
  route: Fixture['route'];
  locale: string;
  repeat: number;
  ms: number;
  costUsd: number;
  usage: Usage;
  stopReason: string | null;
} & ({ ok: true; data: unknown } | { ok: false; error: string; detail: unknown });

export type RunFile = {
  config: string;
  startedAt: string;
  model: string;
  /** Absent in the forced-tool baseline, which had a `transport` instead;
   *  `'app'` for the app's own settings (askOptionsFor). */
  options?: AskOptions | 'app';
  note: string;
  records: RunRecord[];
};
