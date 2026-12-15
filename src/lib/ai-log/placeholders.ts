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

/** What a token points at: `ev` an entry version, `pv` a profile version,
 *  `ne` an AI note event. */
export type RefKind = 'ev' | 'pv' | 'ne';

export function refToken(kind: RefKind, id: string, field: string): string {
  return `${OPEN}${kind}:${id}:${field}${CLOSE}`;
}

const TOKEN_PARTS = /^⟦(ev|pv|ne):([^:⟧]+):([^⟧]+)⟧$/;

/** A token's parts, or null for anything refToken does not build. */
export function parseRefToken(token: string): { kind: RefKind; id: string; field: string } | null {
  const match = TOKEN_PARTS.exec(token);
  if (!match) return null;
  return { kind: match[1] as RefKind, id: match[2], field: match[3] };
}

export type PromptSegment = { text: string } | { token: string };

/** A stored prompt as its literal runs and its tokens, in order, so a page
 *  can mark each expanded passage. Joined back, the segments are `stored`. */
export function splitPrompt(stored: string): PromptSegment[] {
  const segments: PromptSegment[] = [];
  let last = 0;
  for (const match of stored.matchAll(TOKEN_PATTERN)) {
    if (match.index > last) segments.push({ text: stored.slice(last, match.index) });
    segments.push({ token: match[0] });
    last = match.index + match[0].length;
  }
  if (last < stored.length) segments.push({ text: stored.slice(last) });
  return segments;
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
