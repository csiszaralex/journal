// What a client shows for the result of a next-safe-action call.

type ActionOutcome = { serverError?: string; validationErrors?: unknown } | undefined;

/** The first message in next-safe-action's nested `{ _errors: [] }` shape. */
function firstValidationMessage(errors: unknown): string | null {
  if (!errors || typeof errors !== 'object') return null;
  for (const [key, value] of Object.entries(errors)) {
    if (key === '_errors' && Array.isArray(value) && typeof value[0] === 'string') return value[0];
    const nested = firstValidationMessage(value);
    if (nested) return nested;
  }
  return null;
}

/**
 * The message to show for a failed action, or null when it succeeded. A
 * missing result (the request never came back) and a validation failure
 * without a message both read as `fallback`.
 */
export function actionFailure(result: ActionOutcome, fallback: string): string | null {
  if (!result) return fallback;
  if (result.serverError) return result.serverError;
  if (result.validationErrors) return firstValidationMessage(result.validationErrors) ?? fallback;
  return null;
}
