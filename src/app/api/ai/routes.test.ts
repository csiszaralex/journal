import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { listAuditLogs } from '@/db/queries/audit';
import { dictionaryFor } from '@/i18n/dictionary';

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
  QUESTIONS_MODEL: 'test-model',
  getAnthropicClient: () => ({ messages: { create } }),
}));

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

function toolAnswer(input: unknown) {
  return {
    content: [{ type: 'tool_use', id: 't1', name: 'x', input }],
    usage: { input_tokens: 11, output_tokens: 7 },
  };
}

function lastAudit() {
  const row = listAuditLogs({ page: 1, limit: 1 }).items[0];
  return { event: row.event, metadata: JSON.parse(row.metadata ?? '{}') };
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
    event: 'ai.emotions',
    tool: 'submit_emotions',
    maxTokens: 256,
    good: { emotions: ['calm'] },
    bad: { emotions: ['a', 'b', 'c', 'd'] },
  },
  {
    name: 'questions',
    handler: questions.POST,
    body: { todayText: 'Kitalalt.', count: 2 },
    event: 'ai.questions',
    tool: 'submit_questions',
    maxTokens: 1024,
    good: { questions: ['Egy?', 'Ketto?'] },
    bad: { questions: ['Csak egy?'] },
  },
  {
    name: 'profile questions',
    handler: profileQuestions.POST,
    body: {},
    event: 'ai.profile-questions',
    tool: 'submit_questions',
    maxTokens: 512,
    good: { questions: ['Egy?', 'Ketto?', 'Harom?'] },
    bad: { questions: [] },
  },
];

describe.each(routes)('POST /api/ai/$name', (r) => {
  it('forces its tool with the cached system prompt and returns the validated answer', async () => {
    create.mockResolvedValue(toolAnswer(r.good));
    const res = await post(r.handler, r.body);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(r.good);

    const request = create.mock.calls[0][0];
    expect(request).toMatchObject({
      model: 'test-model',
      max_tokens: r.maxTokens,
      tool_choice: { type: 'tool', name: r.tool },
      system: [{ type: 'text', cache_control: { type: 'ephemeral' } }],
      messages: [{ role: 'user' }],
    });
    expect(request.tools).toHaveLength(1);
    expect(request.tools[0]).toMatchObject({ name: r.tool, input_schema: { type: 'object' } });
    // Derived from the route's zod check (see toolInputSchema), minus $schema.
    expect(request.tools[0].input_schema).not.toHaveProperty('$schema');
    expect(request.tools[0].input_schema.additionalProperties).toBe(false);
    expect(lastAudit()).toMatchObject({
      event: r.event,
      metadata: { model: 'test-model', input_tokens: 11, output_tokens: 7, success: true },
    });
  });

  it('reads an array the model sent as its JSON text, and audits the repair', async () => {
    const [field, value] = Object.entries(r.good)[0];
    create.mockResolvedValue(toolAnswer({ [field]: JSON.stringify(value) }));
    const res = await post(r.handler, r.body);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(r.good);
    expect(lastAudit().metadata).toMatchObject({ success: true, stringified_fields: [field] });
  });

  it('still refuses a string that is not the expected JSON', async () => {
    const [field] = Object.keys(r.good);
    create.mockResolvedValue(toolAnswer({ [field]: 'nem tomb' }));
    const res = await post(r.handler, r.body);
    expect(res.status).toBe(502);
    expect(lastAudit().metadata).toMatchObject({ success: false, error: 'validation_failed' });
  });

  it('answers 502 when the model skips the tool', async () => {
    create.mockResolvedValue({ content: [{ type: 'text', text: 'no' }], usage: {} });
    const res = await post(r.handler, r.body);
    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({ error: dictionaryFor('en').errors.api.aiBadResponse });
    expect(lastAudit()).toMatchObject({
      event: r.event,
      metadata: { success: false, error: 'no_tool_use' },
    });
  });

  it('answers 502 when the tool input breaks the contract', async () => {
    create.mockResolvedValue(toolAnswer(r.bad));
    const res = await post(r.handler, r.body);
    expect(res.status).toBe(502);
    expect(lastAudit()).toMatchObject({
      event: r.event,
      metadata: { success: false, error: 'validation_failed' },
    });
  });

  it('answers 500 when the call throws', async () => {
    create.mockRejectedValue(new Error('network'));
    const res = await post(r.handler, r.body);
    expect(res.status).toBe(500);
    expect(lastAudit()).toMatchObject({ event: r.event, metadata: { success: false, error: 'exception' } });
  });
});

describe('POST /api/ai/questions', () => {
  it('audits the mode and the count', async () => {
    create.mockResolvedValue(toolAnswer({ questions: ['Egy?', 'Ketto?'] }));
    await post(questions.POST, { todayText: 'Kitalalt.', count: 2 });
    expect(lastAudit().metadata).toMatchObject({ mode: 'daily', count: 2 });
  });

  it('refuses a summary request without its period start', async () => {
    const res = await post(questions.POST, { mode: 'summary' });
    expect(res.status).toBe(400);
    expect(create).not.toHaveBeenCalled();
  });
});
