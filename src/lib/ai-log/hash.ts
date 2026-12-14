import { createHash } from 'node:crypto';
import { expandPrompt } from './placeholders';

/** The hex sha256 of a text: the system prompt's key and the fingerprint of a
 *  user message stored with placeholders. */
export function sha256Hex(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

/**
 * Whether a user message stored with placeholders still expands to the one
 * that was sent. The referenced rows are not meant to change, but nothing in
 * the database stops it; this is how the page notices if one did.
 */
export function expandsToSent(
  stored: string,
  sentSha256: string,
  resolve: (token: string) => string | null,
): boolean {
  return sha256Hex(expandPrompt(stored, resolve)) === sentSha256;
}
