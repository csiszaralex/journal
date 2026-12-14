import { NextResponse, type NextRequest } from 'next/server';
import { REQUEST_PATH_HEADER, requestPath } from '@/lib/return-path';

/**
 * Hands each page its own path in a request header, so a page that finds no
 * session can send the user to sign-in and back here afterwards
 * (requirePageSession in src/lib/auth.ts). Nothing else: the auth check
 * itself stays in the pages.
 */
export function proxy(request: NextRequest) {
  const headers = new Headers(request.headers);
  headers.set(REQUEST_PATH_HEADER, requestPath(request.nextUrl));
  return NextResponse.next({ request: { headers } });
}

export const config = {
  // Pages only: not the API, Next's own files, the sign-in page or any file
  // with an extension (icons, the service worker, the manifest).
  matcher: ['/((?!api/|_next/|sign-in|.*\\..*).*)'],
};
