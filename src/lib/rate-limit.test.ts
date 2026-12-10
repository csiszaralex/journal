import { describe, expect, it } from 'vitest';
import { clientIp } from './rate-limit';

function ip(headers: Record<string, string>) {
  return clientIp(new Request('https://naplo.example.test/', { headers }));
}

describe('clientIp', () => {
  it('takes the address the proxy appended, not one the client forged in front of it', () => {
    expect(ip({ 'x-forwarded-for': '198.51.100.7, 203.0.113.9' })).toBe('203.0.113.9');
    expect(ip({ 'x-forwarded-for': '203.0.113.9' })).toBe('203.0.113.9');
  });

  it('falls back to X-Real-IP, then to one shared key', () => {
    expect(ip({ 'x-real-ip': '203.0.113.9' })).toBe('203.0.113.9');
    expect(ip({})).toBe('unknown');
  });
});
