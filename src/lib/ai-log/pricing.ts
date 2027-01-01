// The one price table: what a logged call cost, computed when it is logged and
// stored with it, so a later price change does not rewrite old rows.

import type { AiUsage } from '@/lib/ai/ask';

/**
 * USD per million tokens. `cacheWrite` is the 5-minute cache write
 * (1.25 × input), which is what `cache_control: ephemeral` buys. Also used by
 * scripts/ai-compare (`costOf`), so this module stays free of server imports.
 */
export const CLAUDE_PRICES: Record<string, { input: number; output: number; cacheRead: number; cacheWrite: number }> = {
  // Source: Anthropic model docs as of 2026-12-13.
  'claude-opus-5-5': { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5 },
  // Source: Anthropic model docs as of 2026-12-10 (same prices as Opus 5.5).
  'claude-opus-5-6': { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5 },
  // Source: the published prices on 2026-12-11 (from scripts/ai-compare).
  'claude-sonnet-4-6': { input: 3, output: 15, cacheRead: 0.3, cacheWrite: 3.75 },
  'claude-sonnet-5-5': { input: 2, output: 10, cacheRead: 0.1, cacheWrite: 2.5 },
};

/**
 * What a Claude call cost in USD, or null for a model without a price.
 * `output_tokens` already includes the thinking tokens, so `thinking_tokens`
 * (kept for display) is not added again.
 */
export function claudeCostUsd(model: string, usage: AiUsage): number | null {
  const price = CLAUDE_PRICES[model];
  if (!price) return null;
  return (
    (usage.input_tokens * price.input +
      usage.output_tokens * price.output +
      usage.cache_read_input_tokens * price.cacheRead +
      usage.cache_creation_input_tokens * price.cacheWrite) /
    1_000_000
  );
}

/**
 * ElevenLabs credits per minute of Scribe audio. The README's estimate, not
 * confirmed against the ElevenLabs dashboard (issue #65).
 */
export const SCRIBE_CREDITS_PER_MINUTE = 33;

/**
 * USD per ElevenLabs credit. 0 on the free plan; on a paid plan set it from
 * the plan's price (Scribe is $0.20 per audio hour on self-serve plans,
 * ElevenLabs changelog 2026-11-17).
 */
export const SCRIBE_USD_PER_CREDIT = 0;

/** ElevenLabs credits a month: the plan's monthly credits as Alex stated them
 *  on 2026-12-13. The AI log page measures the month's credits against it. */
export const SCRIBE_MONTHLY_CREDITS = 10_000;

/** ElevenLabs charges at least one credit per request. */
const SCRIBE_MIN_CREDITS = 1;

/** What a transcription cost; both unknown (null, not 0) without its length. */
export function scribeCost(audioMs: number | null): { credits: number | null; usd: number | null } {
  if (audioMs === null) return { credits: null, usd: null };
  const credits = Math.max(SCRIBE_MIN_CREDITS, (audioMs / 60_000) * SCRIBE_CREDITS_PER_MINUTE);
  return { credits, usd: credits * SCRIBE_USD_PER_CREDIT };
}
