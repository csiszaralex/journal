import { describe, expect, it } from 'vitest';
import { requestPath, signInPathFor } from './return-path';

describe('requestPath', () => {
  it('is the path and query of the request', () => {
    expect(requestPath(new URL('https://naplo.example/calendar?month=2026-12'))).toBe('/calendar?month=2026-12');
  });

  it("leaves out Next's RSC cache-busting parameter", () => {
    expect(requestPath(new URL('https://naplo.example/search?q=a&_rsc=1x2y'))).toBe('/search?q=a');
    expect(requestPath(new URL('https://naplo.example/settings?_rsc=1x2y'))).toBe('/settings');
  });
});

describe('signInPathFor', () => {
  it('carries the page to return to', () => {
    expect(signInPathFor('/calendar?month=2026-12')).toBe('/sign-in?from=%2Fcalendar%3Fmonth%3D2026-12');
  });

  it('is the bare sign-in page for home, a missing path or one that could leave the site', () => {
    for (const from of ['/', null, '//evil.example', 'https://evil.example/x']) {
      expect(signInPathFor(from)).toBe('/sign-in');
    }
  });
});
