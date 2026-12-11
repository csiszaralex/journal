// One model call whose answer is a validated object. A route builds the
// request (AiRequest: its prompt and the zod check its answer must pass); this
// sends it as a single forced tool call and reads the tool's input back.
//
// Free of server imports (env, database, Next), so a script can send exactly
// the requests the app sends; the route glue (audit line, HTTP response) is in
// `forced-tool.ts`.

import type Anthropic from '@anthropic-ai/sdk';
import { z } from 'zod';

/** What a route asks the model: its prompt, and the answer it accepts. */
export type AiRequest<Output extends z.ZodObject = z.ZodObject> = {
  system: string;
  user: string;
  maxTokens: number;
  tool: { name: string; description: string; output: Output };
};

export type AiUsage = { input_tokens: number; output_tokens: number };

export type AiAnswer<Output extends z.ZodObject> =
  | { ok: true; data: z.output<Output>; usage: AiUsage; stopReason: string | null }
  | {
      ok: false;
      error: 'no_tool_use' | 'validation_failed';
      /** What came back instead: the content blocks, or the failed input. */
      detail: unknown;
      usage: AiUsage;
      stopReason: string | null;
    };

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
 * Sends `request` to `model` with its one tool forced, and returns the tool's
 * input once it passes `request.tool.output`. A thrown call is not caught.
 */
export async function askWithForcedTool<Output extends z.ZodObject>(
  client: Anthropic,
  model: string,
  request: AiRequest<Output>,
): Promise<AiAnswer<Output>> {
  const { tool } = request;
  const message = await client.messages.create({
    model,
    max_tokens: request.maxTokens,
    system: [{ type: 'text', text: request.system, cache_control: { type: 'ephemeral' } }],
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
    messages: [{ role: 'user', content: request.user }],
  });
  const usage = { input_tokens: message.usage.input_tokens, output_tokens: message.usage.output_tokens };
  const stopReason = message.stop_reason ?? null;

  const toolUse = message.content.find((b) => b.type === 'tool_use');
  if (!toolUse) return { ok: false, error: 'no_tool_use', detail: message.content, usage, stopReason };

  const validated = tool.output.safeParse(toolUse.input);
  if (!validated.success) {
    return { ok: false, error: 'validation_failed', detail: toolUse.input, usage, stopReason };
  }
  return { ok: true, data: validated.data, usage, stopReason };
}
