import { env } from '@/env';

/**
 * The public origin the app is served at, taken from AUTH_URL.
 *
 * Behind the reverse proxy the request's own Host and protocol are whatever the
 * proxy forwards, so anything that must name the real origin (the passkey
 * relying party, the cross-site check on writes) reads it from here. Null when
 * AUTH_URL is unset, as in `next dev`, where callers fall back to the request.
 */
export function configuredAppOrigin(): URL | null {
  return env.AUTH_URL ? new URL(env.AUTH_URL) : null;
}
