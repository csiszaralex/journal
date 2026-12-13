// Stores logged prompts compactly: long passages that are already kept
// verbatim in immutable rows (entry versions, profile versions) are swapped
// for a token and expanded again when the log is shown. The stored form must
// expand back byte for byte, so compression is verified and falls back to the
// raw text; the referenced rows must never change, or the expansion would drift.

export type PromptRef = { token: string; value: string };

export const MIN_PLACEHOLDER_CHARS = 16;

const OPEN = '⟦';
const CLOSE = '⟧';
const TOKEN_PATTERN = /⟦[^⟧]*⟧/g;

export function refToken(kind: 'ev' | 'pv', id: string, field: string): string {
  return `${OPEN}${kind}:${id}:${field}${CLOSE}`;
}

export function expandPrompt(stored: string, resolve: (token: string) => string | null): string {
  return stored.replace(TOKEN_PATTERN, (token) => resolve(token) ?? token);
}

export function compressPrompt(
  text: string,
  refs: PromptRef[],
): { stored: string; placeholders: boolean } {
  const raw = { stored: text, placeholders: false };
  if (text.includes(OPEN)) return raw;

  const byToken = new Map<string, string>();
  for (const ref of refs) {
    if (ref.value.length >= MIN_PLACEHOLDER_CHARS && !byToken.has(ref.token)) {
      byToken.set(ref.token, ref.value);
    }
  }

  const ordered = [...byToken].sort((a, b) => b[1].length - a[1].length);
  let stored = text;
  for (const [token, value] of ordered) {
    stored = stored.split(value).join(token);
  }

  if (stored === text) return raw;
  if (expandPrompt(stored, (token) => byToken.get(token) ?? null) !== text) return raw;
  return { stored, placeholders: true };
}
