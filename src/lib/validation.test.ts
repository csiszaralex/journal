import { describe, expect, it } from 'vitest';
import { dictionaryFor } from '@/i18n/dictionary';
import { TAXONOMY_ITEMS_PER_ENTRY_MAX, TAXONOMY_NAME_MAX_LENGTH } from './taxonomy-config';
import {
  makeEntryInputObjectSchema,
  pushSubscribeSchema,
  pushUnsubscribeSchema,
  timeZoneSchema,
} from './validation';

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

describe('entry tags and emotions', () => {
  // The dictionary only supplies messages; any language will do.
  const schema = makeEntryInputObjectSchema(dictionaryFor('en'));
  const parse = (extra: Record<string, unknown>) =>
    schema.safeParse({ entry_date: '2026-05-01', text: 'x', ...extra });

  it('turns the JSON lists into name arrays, empty when omitted', () => {
    const ok = parse({ tags: '["Seta"," Tea "]', emotions: '["Nyugalom"]' });
    expect(ok.success && ok.data.tags).toEqual(['Seta', 'Tea']);
    expect(ok.success && ok.data.emotions).toEqual(['Nyugalom']);
    const empty = parse({});
    expect(empty.success && [empty.data.tags, empty.data.emotions]).toEqual([[], []]);
  });

  it('refuses a malformed list instead of saving the entry without it', () => {
    expect(parse({ tags: '["Seta"' }).success).toBe(false);
    expect(parse({ emotions: '{"a":1}' }).success).toBe(false);
    expect(parse({ tags: '[""]' }).success).toBe(false);
  });

  it('refuses names and lists over the limits', () => {
    expect(parse({ tags: JSON.stringify(['x'.repeat(TAXONOMY_NAME_MAX_LENGTH + 1)]) }).success).toBe(
      false,
    );
    const tooMany = Array.from({ length: TAXONOMY_ITEMS_PER_ENTRY_MAX + 1 }, (_, i) => `t${i}`);
    expect(parse({ emotions: JSON.stringify(tooMany) }).success).toBe(false);
  });
});
