// Where sign-in sends the user back to. A page cannot read its own URL in a
// server component, so src/proxy.ts copies it into a request header, and
// requirePageSession (src/lib/auth.ts) turns it into `/sign-in?from=…`.

import type { Route } from 'next';
import { safeReturnPath } from './inactivity';

/** The request header src/proxy.ts sets: the page's path and query. Set on
 *  every request it matches, so a value the browser sent is overwritten. */
export const REQUEST_PATH_HEADER = 'x-journal-request-path';

/** The path and query of a page request, without Next's `_rsc` parameter
 *  (a client navigation's cache key, not part of the page's address). */
export function requestPath(url: URL): string {
  const params = new URLSearchParams(url.search);
  params.delete('_rsc');
  const query = params.toString();
  return query ? `${url.pathname}?${query}` : url.pathname;
}

/** The sign-in page, with `from` when there is somewhere on this site other
 *  than home to return to. */
export function signInPathFor(from: string | null): Route {
  const path = safeReturnPath(from);
  if (!path || path === '/') return '/sign-in';
  return `/sign-in?${new URLSearchParams({ from: path })}` as Route;
}
