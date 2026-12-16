import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { sql } from 'drizzle-orm';
import { db } from '@/db/client';
import { applyNoteOps, listLiveNotes } from '@/db/queries/ai-notes';
import { listAuditLogs } from '@/db/queries/audit';
import { createEntry } from '@/db/queries/entries';
import {
  addProfileFact,
  deleteProfileFact,
  deleteProfileQaItem,
  insertProfileQaItems,
  listProfileFacts,
  listProfileQa,
  listProfileVersions,
  setProfileBio,
  updateProfileQaAnswer,
} from '@/db/queries/profile';
import { aiCalls } from '@/db/schema';
import { refToken } from '@/lib/ai-log/placeholders';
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
    content: [{ type: 'text', text: JSON.stringify({ questions: { question_1: { question: 'What did the trip change?', placeholder: 'It changed…' } } }) }],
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

describe('POST /api/ai/questions and the AI log', () => {
  it('logs the call with placeholders for the entry texts, answers and the profile, and writes no audit line', async () => {
    // The profile this test asserts on, built here so the test does not depend
    // on the ones above: the first question unanswered, the second answered.
    for (const item of listProfileQa()) deleteProfileQaItem(item.id);
    insertProfileQaItems(['Any siblings?', 'What do you do for fun?']);
    const [, fun] = listProfileQa();
    updateProfileQaAnswer(fun.id, 'Rowing on the lake at dawn.');
    setProfileBio('Grew up in a small river town.');
    for (const fact of listProfileFacts()) deleteProfileFact(fact.id);
    addProfileFact('Keeps two bees in the garden.');

    // A pair whose position (1) differs from its index among the answered pairs (0).
    const first = createEntry({
      entry_date: '2026-03-01',
      text: 'Walked along the river after work.',
      qa_pairs: [
        { position: 0, question: 'What did you eat?', answer: '' },
        { position: 1, question: 'Who was there?', answer: 'My sister came along too.' },
      ],
    });
    const second = createEntry({ entry_date: '2026-03-02', text: 'Baked bread for the neighbours.' });
    const auditBefore = listAuditLogs({ page: 1, limit: 1 }).total;

    const res = await post({ count: 1, referenceDate: '2026-03-03' });
    expect(res.status).toBe(200);

    const [row] = db.select().from(aiCalls).orderBy(sql`rowid desc`).limit(1).all();
    const [profile] = listProfileVersions();
    expect(profile.qa.map((q) => q.position)).toEqual([0, 1]);
    expect(row).toMatchObject({ feature: 'questions', outcome: 'ok', placeholders: true });
    expect(JSON.parse(row.meta ?? '{}')).toEqual({ mode: 'daily', count: 1 });
    expect(row.user_text).toContain(refToken('ev', first.version.id, 'text'));
    expect(row.user_text).toContain(refToken('ev', first.version.id, 'qa.1.answer'));
    expect(row.user_text).toContain(refToken('ev', second.version.id, 'text'));
    expect(row.user_text).toContain(refToken('pv', profile.id, 'bio'));
    expect(row.user_text).toContain(refToken('pv', profile.id, 'qa.1.answer'));
    expect(row.user_text).toContain(refToken('pv', profile.id, 'facts.0'));
    expect(row.user_text).not.toContain('Keeps two bees');
    expect(row.user_text).not.toContain('Walked along the river');
    expect(row.user_text).not.toContain('Rowing on the lake');
    expect(listAuditLogs({ page: 1, limit: 1 }).total).toBe(auditBefore);
  });

  it('sends the live notes by kind, logs each by reference, and logs a padded bio as the prompt renders it', async () => {
    setProfileBio('   Grew up in a small river town.  ');
    applyNoteOps(
      [
        { op: 'add', kind: 'interest', text: 'Rows on the lake at dawn.', reason: 'r' },
        { op: 'add', kind: 'asking', text: 'Ask about the rowing club gently.', reason: 'r' },
      ],
      { entryVersionId: null, aiCallId: null, now: Date.now() },
    );
    const notes = listLiveNotes();
    expect((await post({ count: 1 })).status).toBe(200);
    const sent = sentUserMessage();
    expect(sent).toContain('- (interest) Rows on the lake at dawn.');
    expect(sent.split('Ask about the rowing club gently.')).toHaveLength(2);
    const [row] = db.select().from(aiCalls).orderBy(sql`rowid desc`).limit(1).all();
    const [profile] = listProfileVersions();
    for (const note of notes) expect(row.user_text).toContain(refToken('ne', note.lastEventId, 'text'));
    // Stored trimmed (setProfileBio), so the stored bio is what the prompt renders.
    expect(profile.bio).toBe('Grew up in a small river town.');
    expect(row.user_text).toContain(refToken('pv', profile.id, 'bio'));
    expect(row.user_text).not.toContain('Grew up in a small river town.');
  });
});
