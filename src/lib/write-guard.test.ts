import { describe, expect, it } from 'vitest';
import { refuseWrite } from './write-guard';

const APP = 'https://naplo.example.test';
const JSON_TYPE = { 'content-type': 'application/json' };

function post(headers: Record<string, string>) {
  return refuseWrite(new Request(`${APP}/api/x`, { method: 'POST', headers }), APP);
}

describe('refuseWrite', () => {
  it('lets a same-origin JSON write through', () => {
    expect(post({ ...JSON_TYPE, 'sec-fetch-site': 'same-origin' })).toBeNull();
    expect(
      post({ 'sec-fetch-site': 'same-origin', 'content-type': 'application/json; charset=utf-8' }),
    ).toBeNull();
  });

  it('refuses a sibling host even though it counts as the same site', () => {
    expect(
      post({ ...JSON_TYPE, 'sec-fetch-site': 'same-site', origin: 'https://other.example.test' }),
    ).toBe('cross-origin');
  });

  it('refuses a cross-site write', () => {
    expect(post({ ...JSON_TYPE, 'sec-fetch-site': 'cross-site' })).toBe('cross-origin');
  });

  it('falls back to Origin when the browser sends no Sec-Fetch-Site', () => {
    expect(post({ ...JSON_TYPE, origin: APP })).toBeNull();
    expect(post({ ...JSON_TYPE, origin: 'https://other.example.test' })).toBe('cross-origin');
  });

  it('lets a non-browser request through, which carries no cookie of the user', () => {
    expect(post(JSON_TYPE)).toBeNull();
  });

  it('refuses a body that is not JSON', () => {
    expect(
      post({ 'sec-fetch-site': 'same-origin', 'content-type': 'application/x-www-form-urlencoded' }),
    ).toBe('not-json');
    expect(post({ 'sec-fetch-site': 'same-origin' })).toBe('not-json');
  });
});
