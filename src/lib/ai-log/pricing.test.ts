import { describe, expect, it } from 'vitest';
import type { AiUsage } from '@/lib/ai/ask';
import { claudeCostUsd, scribeCost } from './pricing';

const none: AiUsage = {
  input_tokens: 0,
  output_tokens: 0,
  cache_read_input_tokens: 0,
  cache_creation_input_tokens: 0,
  thinking_tokens: null,
};
const MILLION = 1_000_000;

describe('claudeCostUsd', () => {
  it('prices a million input tokens of claude-opus-5-5 at 4 USD', () => {
    expect(claudeCostUsd('claude-opus-5-5', { ...none, input_tokens: MILLION })).toBe(4);
  });

  it('prices output tokens', () => {
    expect(claudeCostUsd('claude-opus-5-5', { ...none, output_tokens: MILLION })).toBe(20);
  });

  it('prices cache reads', () => {
    expect(claudeCostUsd('claude-opus-5-5', { ...none, cache_read_input_tokens: MILLION })).toBe(0.2);
  });

  it('prices cache writes', () => {
    expect(claudeCostUsd('claude-opus-5-5', { ...none, cache_creation_input_tokens: MILLION })).toBe(5);
  });

  it('does not add thinking tokens again: output already includes them', () => {
    expect(claudeCostUsd('claude-opus-5-5', { ...none, output_tokens: MILLION, thinking_tokens: MILLION })).toBe(20);
  });

  it('is null for an unknown model', () => {
    expect(claudeCostUsd('claude-unknown-1', { ...none, input_tokens: MILLION })).toBeNull();
  });
});

describe('scribeCost', () => {
  it('a minute of audio is 33 credits and no dollars on the free plan', () => {
    expect(scribeCost(60_000)).toEqual({ credits: 33, usd: 0 });
  });

  it('charges at least one credit', () => {
    expect(scribeCost(500).credits).toBe(1);
  });

  it('an unknown duration leaves both unknown, not zero', () => {
    expect(scribeCost(null)).toEqual({ credits: null, usd: null });
  });
});
