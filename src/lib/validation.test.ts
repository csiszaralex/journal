import { describe, expect, it } from 'vitest';
import { pushSubscribeSchema, pushUnsubscribeSchema, timeZoneSchema } from './validation';

function subscribes(endpoint: string, timezone = 'Europe/Budapest') {
  return pushSubscribeSchema.safeParse({ endpoint, timezone, keys: { p256dh: 'a', auth: 'b' } })
    .success;
}

describe('pushSubscribeSchema', () => {
  it.each([
    'https://fcm.googleapis.com/fcm/send/abc',
    'https://updates.push.services.mozilla.com/wpush/v2/abc',
    'https://web.push.apple.com/abc',
    'https://wns2-db5p.notify.windows.com/w/?token=abc',
  ])('accepts the push service %s', (endpoint) => {
    expect(subscribes(endpoint)).toBe(true);
  });

  it.each([
    'http://fcm.googleapis.com/fcm/send/abc',
    'https://journal-web-1:3000/api/health',
    'https://evilnotify.windows.com/abc',
    'https://fcm.googleapis.com.example.test/abc',
  ])('refuses %s', (endpoint) => {
    expect(subscribes(endpoint)).toBe(false);
  });

  it('refuses an unknown time zone', () => {
    expect(subscribes('https://fcm.googleapis.com/fcm/send/abc', 'Mars/Olympus')).toBe(false);
  });
});

describe('pushUnsubscribeSchema', () => {
  it('still removes an endpoint outside the push service list', () => {
    expect(pushUnsubscribeSchema.safeParse({ endpoint: 'https://old.example.test/x' }).success).toBe(
      true,
    );
  });
});

describe('timeZoneSchema', () => {
  it('accepts IANA names and refuses anything else', () => {
    expect(timeZoneSchema.safeParse('America/New_York').success).toBe(true);
    expect(timeZoneSchema.safeParse('Nope/Nope').success).toBe(false);
  });
});
