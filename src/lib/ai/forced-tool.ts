// The one way the AI routes talk to the model: a single forced tool call whose
// input is the route's answer. Each route keeps its own prompt; the call, the
// checks, the failure responses and the audit line are the same for all three.

import { NextResponse } from 'next/server';
import { z } from 'zod';
import { logAudit } from '@/db/queries/audit';
import type { Dictionary } from '@/i18n/dictionary';
import { getAnthropicClient, QUESTIONS_MODEL } from '@/lib/ai/anthropic';

type AiAuditEvent = 'ai.emotions' | 'ai.questions' | 'ai.profile-questions';

// Keywords strict tool use does not take. They stay in the zod schema, which
// still enforces them on the answer; the API is only told the shape. Strict
// mode also wants every object closed, which zod's input-side schema is not.
const STRICT_UNSUPPORTED = ['minLength', 'maxLength', 'minItems', 'maxItems', 'minimum', 'maximum'];

function forStrictMode(schema: unknown): unknown {
  if (Array.isArray(schema)) return schema.map(forStrictMode);
  if (!schema || typeof schema !== 'object') return schema;
  const node = Object.fromEntries(
    Object.entries(schema)
      .filter(([key]) => !STRICT_UNSUPPORTED.includes(key))
      .map(([key, value]) => [key, forStrictMode(value)]),
  );
  if (node.type === 'object') node.additionalProperties = false;
  return node;
}

/**
 * A tool's input schema for the API, derived from the zod schema that later
 * checks the same input. It describes what the model may send (`io: 'input'`,
 * before any transform), minus `$schema`, in the form strict mode takes.
 */
export function toolInputSchema(output: z.ZodObject) {
  const schema = z.toJSONSchema(output, { io: 'input' });
  delete schema.$schema;
  return forStrictMode(schema) as { type: 'object'; [key: string]: unknown };
}

/**
 * A list of exactly `count` items, in a form strict mode can hold the model
 * to. Strict mode cannot bound an array, and an unbounded one now and then ran
 * on until `max_tokens` cut it off; so the model fills `count` required slots
 * (`question_1`, `question_2`, …) and the answer is read back as an array.
 */
export function exactList<Item extends z.ZodType>(count: number, slot: string, item: Item) {
  const shape = Object.fromEntries(
    Array.from({ length: count }, (_, i) => [`${slot}_${i + 1}`, item]),
  ) as Record<string, Item>;
  return z.object(shape).transform((slots) => Object.values(slots) as z.output<Item>[]);
}

/**
 * Calls the model with one tool it must use, and answers the request with the
 * tool's input once it passes `tool.output`.
 *
 * Failures map to the same responses on every route: no tool call or an input
 * outside the contract is a 502 (the model answered, but not usefully), a
 * thrown call is a 500. Each outcome writes one `event` audit line; `audit`
 * adds route detail to all of them, `successAudit` to the successful one.
 */
export async function respondWithForcedTool<Output extends z.ZodObject>(options: {
  event: AiAuditEvent;
  d: Dictionary;
  system: string;
  user: string;
  maxTokens: number;
  tool: { name: string; description: string; output: Output };
  audit?: Record<string, unknown>;
  successAudit?: Record<string, unknown>;
}): Promise<NextResponse> {
  const { event, d, tool } = options;
  const logTag = `[${event.replace('.', '/')}]`;
  const base = { model: QUESTIONS_MODEL, ...options.audit };

  try {
    const message = await getAnthropicClient().messages.create({
      model: QUESTIONS_MODEL,
      max_tokens: options.maxTokens,
      system: [{ type: 'text', text: options.system, cache_control: { type: 'ephemeral' } }],
      tools: [
        {
          name: tool.name,
          description: tool.description,
          input_schema: toolInputSchema(tool.output),
          // Without it the model, given Hungarian text with quotes in it, sent
          // most arrays as their JSON text, often broken by an unescaped quote.
          strict: true,
        },
      ],
      tool_choice: { type: 'tool', name: tool.name },
      messages: [{ role: 'user', content: options.user }],
    });

    const toolUse = message.content.find((b) => b.type === 'tool_use');
    if (!toolUse) {
      console.error(logTag, 'no tool_use block in response');
      logAudit(event, { ...base, success: false, error: 'no_tool_use' });
      return NextResponse.json({ error: d.errors.api.aiBadResponse }, { status: 502 });
    }

    const validated = tool.output.safeParse(toolUse.input);
    if (!validated.success) {
      console.error(logTag, 'tool_use input failed validation', validated.error);
      logAudit(event, { ...base, success: false, error: 'validation_failed' });
      return NextResponse.json({ error: d.errors.api.aiBadResponse }, { status: 502 });
    }

    logAudit(event, {
      ...base,
      input_tokens: message.usage.input_tokens,
      output_tokens: message.usage.output_tokens,
      ...options.successAudit,
      success: true,
    });
    return NextResponse.json(validated.data);
  } catch (err) {
    console.error(logTag, err);
    logAudit(event, { ...base, success: false, error: 'exception' });
    return NextResponse.json({ error: d.errors.api.internalError }, { status: 500 });
  }
}
