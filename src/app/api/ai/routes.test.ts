import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { sql } from 'drizzle-orm';
import { db } from '@/db/client';
import { listAuditLogs } from '@/db/queries/audit';
import { aiCalls } from '@/db/schema';
import { dictionaryFor } from '@/i18n/dictionary';
import { z } from 'zod';

// The three AI routes run for real against this file's in-memory database; the
// session, the request language and the Anthropic client are replaced. The
// client records what each route asks for and answers as a test sets it up.
const create = vi.fn();
vi.mock('@/lib/auth', () => ({ auth: async () => ({ user: { id: 'u1' } }) }));
vi.mock('@/i18n/request', () => ({
  getDict: async () => dictionaryFor('en'),
  getLocale: async () => 'en',
}));
// The throttle is the rate-limit module's own business; here it would stop
// the second call.
vi.mock('@/lib/rate-limit', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/rate-limit')>()),
  limitAi: () => ({ ok: true }),
}));
vi.mock('@/lib/ai/anthropic', () => ({
  getAnthropicClient: () => ({ messages: { create } }),
}));
const { QUESTIONS_MODEL, askOptionsFor } = await import('@/lib/ai/model-config');

const emotions = await import('./emotions/route');
const questions = await import('./questions/route');
const profileQuestions = await import('./profile-questions/route');

function post(handler: (req: NextRequest) => Promise<Response>, body: unknown = {}) {
  return handler(
    new NextRequest('http://localhost:3000/api/ai/x', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'sec-fetch-site': 'same-origin' },
      body: JSON.stringify(body),
    }),
  );
}

function jsonAnswer(answer: unknown) {
  return {
    content: [{ type: 'text', text: JSON.stringify(answer) }],
    stop_reason: 'end_turn',
    usage: { input_tokens: 11, output_tokens: 7 },
  };
}

/** The newest `ai_calls` row: each call writes one. */
function lastCall() {
  return db.select().from(aiCalls).orderBy(sql`rowid desc`).limit(1).all()[0];
}

beforeEach(() => {
  create.mockReset();
  // The routes log every failure; the tests cause them on purpose.
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

const routes = [
  {
    name: 'emotions',
    handler: emotions.POST,
    body: { entryContent: 'Kitalalt.' },
    feature: 'emotions',
    maxTokens: 256,
    good: { emotions: ['calm'] },
    long: { emotions: ['a', 'b', 'c', 'd', 'e'] },
    cut: { emotions: ['a', 'b', 'c'] },
    bad: { emotions: [''] },
  },
  {
    name: 'questions',
    handler: questions.POST,
    body: { todayText: 'Kitalalt.', count: 2 },
    feature: 'questions',
    maxTokens: 1024,
    // The model fills numbered slots (see exactList); the route answers a list.
    answer: {
      questions: {
        question_1: { question: 'Egy?', placeholder: 'Kezdd azzal…' },
        question_2: { question: 'Ketto?', placeholder: 'Mesélj…' },
      },
    },
    good: {
      questions: [
        { question: 'Egy?', placeholder: 'Kezdd azzal…' },
        { question: 'Ketto?', placeholder: 'Mesélj…' },
      ],
    },
    bad: { questions: { question_1: { question: 'Csak egy?', placeholder: 'x' } } },
  },
  {
    name: 'profile questions',
    handler: profileQuestions.POST,
    body: {},
    feature: 'profile-questions',
    maxTokens: 512,
    good: { questions: ['Egy?', 'Ketto?', 'Harom?'] },
    long: { questions: ['1?', '2?', '3?', '4?', '5?', '6?'] },
    cut: { questions: ['1?', '2?', '3?', '4?', '5?'] },
    bad: { questions: ['Egy?', 'Ketto?'] },
  },
];

describe.each(routes)('POST /api/ai/$name', (r) => {
  it('asks for its JSON shape with the cached system prompt and returns the validated answer', async () => {
    create.mockResolvedValue(jsonAnswer(r.answer ?? r.good));
    const res = await post(r.handler, r.body);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(r.good);

    const request = create.mock.calls[0][0];
    // The route's answer budget, with the app's model settings on top.
    const settings = askOptionsFor({ system: '', user: '', maxTokens: r.maxTokens, output: z.object({}) });
    expect(request).toMatchObject({
      model: QUESTIONS_MODEL,
      max_tokens: settings.maxTokens,
      system: [{ type: 'text', cache_control: { type: 'ephemeral' } }],
      messages: [{ role: 'user' }],
      output_config: {
        effort: settings.effort,
        format: { type: 'json_schema', schema: { type: 'object', additionalProperties: false } },
      },
    });
    expect(settings.maxTokens).toBeGreaterThan(r.maxTokens);
    expect(request.tools).toBeUndefined();
    // Derived from the route's zod check (see outputSchema), minus $schema
    // and the keywords structured outputs refuse.
    const schemaText = JSON.stringify(request.output_config.format.schema);
    for (const keyword of ['$schema', 'minLength', 'maxLength', 'minItems', 'maxItems']) {
      expect(schemaText).not.toContain(`"${keyword}"`);
    }
    expect(lastCall()).toMatchObject({
      provider: 'anthropic',
      feature: r.feature,
      model: QUESTIONS_MODEL,
      outcome: 'ok',
      input_tokens: 11,
      output_tokens: 7,
    });
  });

  it.runIf(r.long)('cuts a list longer than allowed, which structured outputs cannot prevent', async () => {
    create.mockResolvedValue(jsonAnswer(r.long));
    const res = await post(r.handler, r.body);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(r.cut);
  });

  it.each([
    ['no text comes back', { content: [], stop_reason: 'end_turn' }, 'no_answer'],
    ['the text is not JSON', { content: [{ type: 'text', text: 'no' }], stop_reason: 'end_turn' }, 'validation_failed'],
    ['the model declines', { content: [], stop_reason: 'refusal', stop_details: { category: 'general_harms' } }, 'refused'],
    ['max_tokens cuts the answer off', { content: [{ type: 'text', text: '{"a' }], stop_reason: 'max_tokens' }, 'truncated'],
    ['the reply breaks the schema', { content: [{ type: 'text', text: '{"a' }], stop_reason: 'schema_enforcement_failed' }, 'schema_failed'],
  ])('answers 502 when %s', async (_, reply, error) => {
    create.mockResolvedValue({ ...reply, usage: { input_tokens: 1, output_tokens: 1 } });
    const res = await post(r.handler, r.body);
    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({ error: dictionaryFor('en').errors.api.aiBadResponse });
    expect(lastCall()).toMatchObject({ feature: r.feature, outcome: error });
  });

  it('answers 502 when the answer breaks the contract', async () => {
    create.mockResolvedValue(jsonAnswer(r.bad));
    const res = await post(r.handler, r.body);
    expect(res.status).toBe(502);
    expect(lastCall()).toMatchObject({ feature: r.feature, outcome: 'validation_failed' });
  });

  it('answers 500 when the call throws', async () => {
    create.mockRejectedValue(new Error('network'));
    const res = await post(r.handler, r.body);
    expect(res.status).toBe(500);
    // The thrown error's name.
    expect(lastCall()).toMatchObject({ feature: r.feature, outcome: 'Error' });
  });

  it('writes no audit line', async () => {
    create.mockResolvedValue(jsonAnswer(r.answer ?? r.good));
    await post(r.handler, r.body);
    expect(listAuditLogs({ page: 1, limit: 1 }).total).toBe(0);
  });
});

describe('POST /api/ai/questions', () => {
  it('asks for exactly the count, as required numbered slots', async () => {
    create.mockResolvedValue(jsonAnswer({
        questions: {
          question_1: { question: 'Egy?', placeholder: 'Kezdd azzal…' },
          question_2: { question: 'Ketto?', placeholder: 'Mesélj…' },
        },
      }));
    await post(questions.POST, { todayText: 'Kitalalt.', count: 2 });
    // Both the question and its placeholder are required strings.
    const slot = expect.objectContaining({
      type: 'object',
      properties: expect.objectContaining({
        question: expect.objectContaining({ type: 'string' }),
        placeholder: { type: 'string' },
      }),
      required: ['question', 'placeholder'],
    });
    expect(create.mock.calls[0][0].output_config.format.schema.properties.questions).toEqual({
      type: 'object',
      properties: { question_1: slot, question_2: slot },
      required: ['question_1', 'question_2'],
      additionalProperties: false,
    });
  });

  it('logs the mode and the count', async () => {
    create.mockResolvedValue(jsonAnswer({
        questions: {
          question_1: { question: 'Egy?', placeholder: 'Kezdd azzal…' },
          question_2: { question: 'Ketto?', placeholder: 'Mesélj…' },
        },
      }));
    await post(questions.POST, { todayText: 'Kitalalt.', count: 2 });
    expect(JSON.parse(lastCall().meta ?? '{}')).toEqual({ mode: 'daily', count: 2 });
  });

  it('refuses a summary request without its period start', async () => {
    const res = await post(questions.POST, { mode: 'summary' });
    expect(res.status).toBe(400);
    expect(create).not.toHaveBeenCalled();
  });
});
