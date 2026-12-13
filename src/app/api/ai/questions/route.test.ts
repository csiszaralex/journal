import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { insertProfileQaItems, listProfileVersions, setProfileBio, updateProfileQaAnswer, listProfileQa } from '@/db/queries/profile';
import { dictionaryFor } from '@/i18n/dictionary';

// The route runs for real against this file's in-memory database; the session,
// the request language, the rate limit and the Anthropic client are replaced.
const create = vi.fn();
let rateLimitOk = true;
vi.mock('@/lib/auth', () => ({ auth: async () => ({ user: { id: 'u1' } }) }));
vi.mock('@/i18n/request', () => ({
  getDict: async () => dictionaryFor('en'),
  getLocale: async () => 'en',
}));
vi.mock('@/lib/rate-limit', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/rate-limit')>()),
  limitAi: () => (rateLimitOk ? { ok: true } : { ok: false, retryAfter: 1 }),
}));
vi.mock('@/lib/ai/anthropic', () => ({
  getAnthropicClient: () => ({ messages: { create } }),
}));

const route = await import('./route');

function answer() {
  return {
    content: [{ type: 'text', text: JSON.stringify({ questions: { question_1: 'What did the trip change?' } }) }],
    stop_reason: 'end_turn',
    usage: { input_tokens: 11, output_tokens: 7 },
  };
}

function post(body: unknown = { count: 1 }) {
  return route.POST(
    new NextRequest('http://localhost:3000/api/ai/questions', {
      method: 'POST',
      headers: { 'sec-fetch-site': 'same-origin', 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }),
  );
}

function sentUserMessage(): string {
  return create.mock.calls[0][0].messages[0].content;
}

beforeEach(() => {
  create.mockReset();
  create.mockResolvedValue(answer());
  rateLimitOk = true;
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

// Order matters: the in-memory database is shared by the tests of this file,
// and the first two need a profile that has never had content.
describe('POST /api/ai/questions and the profile version', () => {
  it('no profile version: answers without profile context and creates none', async () => {
    const res = await post();
    expect(res.status).toBe(200);
    expect(sentUserMessage()).not.toContain('[User context');
    expect(listProfileVersions()).toEqual([]);
  });

  it('a rejected request locks nothing', async () => {
    setProfileBio('Lives by the sea.');
    expect((await post({ count: 99 })).status).toBe(400);
    rateLimitOk = false;
    expect((await post()).status).toBe(429);
    expect(create).not.toHaveBeenCalled();
    expect(listProfileVersions()[0].locked_at).toBeNull();
  });

  it('sends the locked version bio and answered Q&A, then locks it', async () => {
    insertProfileQaItems(['Where do you work?', 'Any pets?']);
    const [work] = listProfileQa();
    updateProfileQaAnswer(work.id, 'At a small bakery.');
    expect(listProfileVersions()[0].locked_at).toBeNull();

    const res = await post();
    expect(res.status).toBe(200);

    const sent = sentUserMessage();
    expect(sent).toContain('Bio: "Lives by the sea."');
    expect(sent).toContain('- Q: Where do you work? / A: At a small bakery.');
    // Unanswered items are left out of the prompt.
    expect(sent).not.toContain('Any pets?');

    const [version] = listProfileVersions();
    expect(version.locked_at).not.toBeNull();
    expect(version.bio).toBe('Lives by the sea.');
    // The locked version holds exactly what the model call received.
    expect(version.qa.filter((q) => q.answer !== null)).toEqual([
      { position: 0, question: 'Where do you work?', answer: 'At a small bakery.' },
    ]);
  });

  it('an edit after the lock becomes a new version and the locked one keeps its content', async () => {
    setProfileBio('Moved to the mountains.');
    const [newest, locked] = listProfileVersions();
    expect(newest.version_number).toBe(locked.version_number + 1);
    expect(locked.bio).toBe('Lives by the sea.');
  });
});
