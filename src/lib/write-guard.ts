// The check every state-changing API route runs before it reads a body.
//
// The session cookie is SameSite=Lax, which stops other sites but not sibling
// hosts: *.csalex.dev counts as the same site, so a page on any of them could
// POST here with the cookie attached. Server actions have Next's own origin
// check; route handlers have only this.

export type WriteRefusal = 'cross-origin' | 'not-json';

/**
 * Why a write request must be refused, or null when it may proceed.
 *
 * Sec-Fetch-Site decides when the browser sent it: only `same-origin` passes,
 * which also rules out the sibling hosts that `same-site` would let through.
 * A browser too old to send it still sends Origin on a POST, so that is
 * compared with the app's origin instead. A request carrying neither did not
 * come from a browser, and so cannot be riding the user's cookie.
 *
 * Requiring a JSON body as well means a cross-origin page could not send one
 * without a CORS preflight, which this app never answers.
 */
export function refuseWrite(req: Request, appOrigin: string): WriteRefusal | null {
  const fetchSite = req.headers.get('sec-fetch-site');
  const origin = req.headers.get('origin');
  if (fetchSite !== null) {
    if (fetchSite !== 'same-origin') return 'cross-origin';
  } else if (origin !== null && origin !== appOrigin) {
    return 'cross-origin';
  }

  const contentType = req.headers.get('content-type') ?? '';
  if (!contentType.toLowerCase().startsWith('application/json')) return 'not-json';
  return null;
}
