// One model call whose answer is a validated object. A route builds the
// request (AiRequest: its prompt and the zod check its answer must pass); this
// sends it with structured outputs, so the reply is JSON in the request's
// shape, and checks it.
//
// Free of server imports (env, database, Next), so a script can send exactly
// the requests the app sends; the route glue (AI log row, HTTP response) is in
// `respond.ts`.

import type Anthropic from '@anthropic-ai/sdk';
import { z } from 'zod';

/** What a route asks the model: its prompt, and the answer it accepts. */
export type AiRequest<Output extends z.ZodObject = z.ZodObject> = {
  system: string;
  user: string;
  maxTokens: number;
  output: Output;
};

/** Settings a model takes beyond the request itself (see the comparison in
 *  scripts/ai-compare). */
export type AskOptions = {
  effort?: 'low' | 'medium' | 'high';
  /** Overrides `request.maxTokens`, which a thinking model also spends on
   *  its thinking. */
  maxTokens?: number;
  /** Passed to the SDK call as its request options: a deadline (`signal`)
   *  and the retry count. Omitted, the client's defaults apply. */
  requestOptions?: { signal?: AbortSignal; maxRetries?: number };
};

/** Tokens as the response reports them. `input_tokens` excludes the cached
 *  part of the prompt, which is billed apart (read or written). */
export type AiUsage = {
  input_tokens: number;
  cache_read_input_tokens: number;
  cache_creation_input_tokens: number;
  output_tokens: number;
  thinking_tokens: number | null;
};

export type AiFailure =
  /** The model declined (`stop_reason: refusal`). */
  | 'refused'
  /** `max_tokens` cut the reply off. */
  | 'truncated'
  /** No text came back. */
  | 'no_answer'
  /** The model could not hold its reply to the schema
   *  (`stop_reason: schema_enforcement_failed`, Opus 5.6); a resend can succeed. */
  | 'schema_failed'
  /** The text was not JSON, or not the JSON the request accepts. */
  | 'validation_failed';

export type AiAnswer<Output extends z.ZodObject> =
  | {
      ok: true;
      data: z.output<Output>;
      usage: AiUsage;
      stopReason: string | null;
      /** The model's reply text, as it came back. */
      text: string;
    }
  | {
      ok: false;
      error: AiFailure;
      /** What came back instead. */
      detail: unknown;
      usage: AiUsage;
      stopReason: string | null;
      /** The model's reply text, as it came back ('' when there was none). */
      text: string;
    };

// Keywords structured outputs do not take. They stay in the zod schema, which
// still enforces them on the answer; the API is only told the shape. It also
// wants every object closed, which zod's input-side schema is not.
const UNSUPPORTED_KEYWORDS = ['minLength', 'maxLength', 'minItems', 'maxItems', 'minimum', 'maximum'];

function forStructuredOutputs(schema: unknown): unknown {
  if (Array.isArray(schema)) return schema.map(forStructuredOutputs);
  if (!schema || typeof schema !== 'object') return schema;
  const node = Object.fromEntries(
    Object.entries(schema)
      .filter(([key]) => !UNSUPPORTED_KEYWORDS.includes(key))
      .map(([key, value]) => [key, forStructuredOutputs(value)]),
  );
  if (node.type === 'object') node.additionalProperties = false;
  return node;
}

/**
 * The answer's JSON schema for the API, derived from the zod schema that later
 * checks the same answer. It describes what the model may send (`io: 'input'`,
 * before any transform), minus `$schema`, in the form structured outputs take.
 */
export function outputSchema(output: z.ZodObject) {
  const schema = z.toJSONSchema(output, { io: 'input' });
  delete schema.$schema;
  return forStructuredOutputs(schema) as { type: 'object'; [key: string]: unknown };
}

/**
 * A list of exactly `count` items, in a form structured outputs can hold the
 * model to. They cannot bound an array, and an unbounded one now and then ran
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
 * Sends `request` to `model` and returns its answer once it passes
 * `request.output`. A thrown call is not caught.
 */
export async function askStructured<Output extends z.ZodObject>(
  client: Anthropic,
  model: string,
  request: AiRequest<Output>,
  options: AskOptions = {},
): Promise<AiAnswer<Output>> {
  const message = await client.messages.create(
    {
      model,
      max_tokens: options.maxTokens ?? request.maxTokens,
      system: [{ type: 'text', text: request.system, cache_control: { type: 'ephemeral' } }],
      messages: [{ role: 'user', content: request.user }],
      output_config: {
        format: { type: 'json_schema', schema: outputSchema(request.output) },
        ...(options.effort && { effort: options.effort }),
      },
    },
    options.requestOptions,
  );
  const usage = {
    input_tokens: message.usage.input_tokens,
    cache_read_input_tokens: message.usage.cache_read_input_tokens ?? 0,
    cache_creation_input_tokens: message.usage.cache_creation_input_tokens ?? 0,
    output_tokens: message.usage.output_tokens,
    thinking_tokens: message.usage.output_tokens_details?.thinking_tokens ?? null,
  };
  // A string, not the SDK's union: it may lag behind the stop reasons the API sends.
  const stopReason: string | null = message.stop_reason ?? null;
  // A thinking model puts thinking blocks first; the answer is the text.
  const text = message.content
    .flatMap((b) => (b.type === 'text' ? [b.text] : []))
    .join('');
  const fail = (error: AiFailure, detail: unknown): AiAnswer<Output> => ({ ok: false, error, detail, usage, stopReason, text });

  if (stopReason === 'refusal') return fail('refused', message.stop_details ?? text);
  if (stopReason === 'max_tokens') return fail('truncated', text);
  if (stopReason === 'schema_enforcement_failed') return fail('schema_failed', text);
  if (!text) return fail('no_answer', message.content);

  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return fail('validation_failed', text);
  }
  const validated = request.output.safeParse(json);
  if (!validated.success) return fail('validation_failed', json);
  return { ok: true, data: validated.data, usage, stopReason, text };
}
