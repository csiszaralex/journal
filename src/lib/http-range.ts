// The one Range header form the audio route serves: a single byte range.

/**
 * The inclusive byte range a `Range` header asks for in a body of `size`
 * bytes. Handles `bytes=a-b`, `bytes=a-` and `bytes=-n`; an end past the body
 * is clamped to its last byte. Null for no header or any other form (several
 * ranges, another unit), which the caller answers with the whole body;
 * `'unsatisfiable'` for a range that holds no byte of the body (416).
 */
export function parseRange(
  header: string | null,
  size: number,
): { start: number; end: number } | null | 'unsatisfiable' {
  if (header === null) return null;
  const match = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!match) return null;
  const [, from, to] = match;
  if (from === '' && to === '') return null;

  if (from === '') {
    const length = Number(to);
    if (length === 0 || size === 0) return 'unsatisfiable';
    return { start: Math.max(0, size - length), end: size - 1 };
  }

  const start = Number(from);
  const end = to === '' ? size - 1 : Math.min(Number(to), size - 1);
  if (start >= size || start > end) return 'unsatisfiable';
  return { start, end };
}
