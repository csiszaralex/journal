import { describe, expect, it } from 'vitest';
import { MAX_RECORDING_MS } from '@/lib/dictation/config';
import { transcriptCorrectionRequest } from './transcript';

// Measured: 699 Hungarian words = 2171 tokens (messages.countTokens, Opus 5.5);
// a fast speaker is 180 words a minute (the author's own pace is about 138).
const TOKENS_PER_WORD = 3.11;
const FAST_WORDS_PER_MINUTE = 180;

describe('transcriptCorrectionRequest', () => {
  const req = transcriptCorrectionRequest('szia cloud 5 hogy hogy');

  it('names each allowed fix and forbids rephrasing', () => {
    expect(req.system).toMatch(/punctuation/i);
    expect(req.system).toMatch(/misheard/i);
    expect(req.system).toMatch(/repetitions/i);
    expect(req.system).toMatch(/digits/i);
    expect(req.system).toMatch(/MUST NOT rephrase, shorten, add to or translate/);
  });

  it('sends the raw text as the user message', () => {
    expect(req.user).toBe('szia cloud 5 hogy hogy');
  });

  it('has room for a 10-minute transcript', () => {
    const needed = (MAX_RECORDING_MS / 60_000) * FAST_WORDS_PER_MINUTE * TOKENS_PER_WORD;
    expect(req.maxTokens).toBeGreaterThanOrEqual(needed);
  });

  it('accepts { text } and rejects {}', () => {
    expect(req.output.safeParse({ text: 'x' }).success).toBe(true);
    expect(req.output.safeParse({}).success).toBe(false);
  });
});
