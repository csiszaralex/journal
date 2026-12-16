import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { sql } from 'drizzle-orm';
import { db } from '@/db/client';
import { applyNoteOps, listLiveNotes } from '@/db/queries/ai-notes';
import { listAuditLogs } from '@/db/queries/audit';
import { addProfileFact, insertProfileQaItems, listProfileVersions } from '@/db/queries/profile';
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
    content: [{ type: 'text', text: JSON.stringify({ questions: ['a?', 'b?', 'c?'] }) }],
    stop_reason: 'end_turn',
    usage: { input_tokens: 11, output_tokens: 7 },
  };
}

function post() {
  return route.POST(
    new NextRequest('http://localhost:3000/api/ai/profile-questions', {
      method: 'POST',
      headers: { 'sec-fetch-site': 'same-origin', 'content-type': 'application/json' },
      body: '{}',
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
// and the first one needs a profile that has never had content.
describe('POST /api/ai/profile-questions and the profile version', () => {
  it('no profile version: answers with an empty list and creates none', async () => {
    const res = await post();
    expect(res.status).toBe(200);
    expect(sentUserMessage()).toContain('(none yet)');
    expect(listProfileVersions()).toEqual([]);
  });

  it('a rate-limited request locks nothing', async () => {
    insertProfileQaItems(['Where do you work?', 'Any pets?']);
    rateLimitOk = false;
    expect((await post()).status).toBe(429);
    expect(create).not.toHaveBeenCalled();
    expect(listProfileVersions()[0].locked_at).toBeNull();
  });

  it('existing questions are the locked version question texts, and the version gets locked', async () => {
    const res = await post();
    expect(res.status).toBe(200);
    const sent = sentUserMessage();
    expect(sent).toContain('- Where do you work?');
    expect(sent).toContain('- Any pets?');
    const [version] = listProfileVersions();
    expect(version.locked_at).not.toBeNull();
    // The locked version holds exactly the questions the model call received.
    expect(version.qa.map((q) => q.question)).toEqual(['Where do you work?', 'Any pets?']);
  });

  it('logs the call with a placeholder for each question long enough, and writes no audit line', async () => {
    const res = await post();
    expect(res.status).toBe(200);
    const [row] = db.select().from(aiCalls).orderBy(sql`rowid desc`).limit(1).all();
    const [version] = listProfileVersions();
    expect(row).toMatchObject({ feature: 'profile-questions', outcome: 'ok', placeholders: true });
    expect(row.user_text).toContain(refToken('pv', version.id, 'qa.0.question'));
    expect(row.user_text).not.toContain('Where do you work?');
    // Shorter than MIN_PLACEHOLDER_CHARS: stored as sent.
    expect(row.user_text).toContain('- Any pets?');
    expect(listAuditLogs({ page: 1, limit: 1 }).total).toBe(0);
  });

  it('sends the live inferred notes but never an asking tip, and logs them by reference', async () => {
    applyNoteOps(
      [
        { op: 'add', kind: 'situation', text: 'Is between two jobs right now.', reason: 'r' },
        { op: 'add', kind: 'asking', text: 'Ask about the allotment gently.', reason: 'r' },
      ],
      { entryVersionId: null, aiCallId: null, now: Date.now() },
    );
    const [situation] = listLiveNotes().filter((n) => n.kind === 'situation');
    expect((await post()).status).toBe(200);
    const sent = sentUserMessage();
    expect(sent).toContain('- (situation) Is between two jobs right now.');
    expect(sent).not.toContain('allotment');
    const [row] = db.select().from(aiCalls).orderBy(sql`rowid desc`).limit(1).all();
    expect(row.user_text).toContain(refToken('ne', situation.lastEventId, 'text'));
    expect(row.user_text).not.toContain('between two jobs');
  });

  it('sends the user\'s own facts as confirmed and logs each by its profile version reference', async () => {
    const fact = addProfileFact('  Works as a baker in a small town.  ');
    expect((await post()).status).toBe(200);
    const sent = sentUserMessage();
    expect(sent).toContain('## Confirmed by the user');
    expect(sent).toContain('- Works as a baker in a small town.\n');
    const [version] = listProfileVersions();
    expect(version.locked_at).not.toBeNull();
    expect(version.facts.map((f) => f.text)).toEqual(['Works as a baker in a small town.']);
    const [row] = db.select().from(aiCalls).orderBy(sql`rowid desc`).limit(1).all();
    expect(row.user_text).toContain(refToken('pv', version.id, `facts.${fact.position}`));
    expect(row.user_text).not.toContain('baker');
  });
});
