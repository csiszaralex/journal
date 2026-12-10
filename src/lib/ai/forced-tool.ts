// The one way the AI routes talk to the model: a single forced tool call whose
// input is the route's answer. Each route keeps its own prompt; the call, the
// checks, the failure responses and the audit line are the same for all three.

import { NextResponse } from 'next/server';
import { z } from 'zod';
import { logAudit } from '@/db/queries/audit';
import type { Dictionary } from '@/i18n/dictionary';
import { getAnthropicClient, QUESTIONS_MODEL } from '@/lib/ai/anthropic';

type AiAuditEvent = 'ai.emotions' | 'ai.questions' | 'ai.profile-questions';

/**
 * A tool's input schema for the API, derived from the zod schema that later
 * checks the same input, so the model is told exactly the contract the route
 * enforces. `$schema` is left out: the API takes the bare schema.
 */
export function toolInputSchema(output: z.ZodObject) {
  const schema = z.toJSONSchema(output);
  delete schema.$schema;
  return schema as { type: 'object'; [key: string]: unknown };
}

/**
 * The model now and then sends an array or object field as its JSON text
 * (`"[\"a\",\"b\"]"` instead of `["a","b"]`), schema or not. Such a field is
 * parsed back before the check; anything that still does not fit is refused
 * by it as before. Returns the input with the names of the fields it parsed.
 */
function parseStringifiedFields(output: z.ZodObject, input: unknown) {
  const parsed: string[] = [];
  if (!input || typeof input !== 'object') return { input, parsed };
  const fixed: Record<string, unknown> = { ...input };
  for (const [key, field] of Object.entries(output.shape)) {
    const value = fixed[key];
    if (typeof value !== 'string') continue;
    if (!(field instanceof z.ZodArray || field instanceof z.ZodObject)) continue;
    try {
      fixed[key] = JSON.parse(value);
      parsed.push(key);
    } catch {
      // Not JSON: left as it is, for the check to refuse.
    }
  }
  return { input: fixed, parsed };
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

    const { input, parsed } = parseStringifiedFields(tool.output, toolUse.input);
    const validated = tool.output.safeParse(input);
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
      // How often the model needs this, measured where it happens.
      ...(parsed.length > 0 && { stringified_fields: parsed }),
      success: true,
    });
    return NextResponse.json(validated.data);
  } catch (err) {
    console.error(logTag, err);
    logAudit(event, { ...base, success: false, error: 'exception' });
    return NextResponse.json({ error: d.errors.api.internalError }, { status: 500 });
  }
}
