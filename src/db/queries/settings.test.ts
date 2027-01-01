import { describe, expect, it, vi } from 'vitest';
import { db } from '@/db/client';
import { listAuditLogs } from '@/db/queries/audit';
import { appSettings } from '@/db/schema';
import { AI_HISTORY_ENTRIES } from '@/lib/ai/history-config';
import { SUMMARY_GAP_DAYS } from '@/lib/summary-config';
import { DICTATION_CORRECTION, DICTATION_PREVIEW } from '@/lib/dictation/config';
import {
  getBooleanSetting,
  getChoiceSetting,
  getNumericSetting,
  setBooleanSetting,
  setChoiceSetting,
  setNumericSetting,
} from './settings';

vi.mock('@/lib/auth', () => ({ requireUserId: async () => 'u1' }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@/i18n/request', async () => ({
  getDict: async () => (await import('@/i18n/dictionary')).dictionaryFor('en'),
}));

const { setAiHistoryEntriesAction, setSummaryGapDaysAction, setDictationCorrectionAction, setDictationPreviewAction } = await import('@/actions/settings');

function storeRaw(key: string, value: string) {
  db.insert(appSettings)
    .values({ key, value })
    .onConflictDoUpdate({ target: appSettings.key, set: { value } })
    .run();
}

describe.each([
  { name: 'AI history entries', setting: AI_HISTORY_ENTRIES, action: setAiHistoryEntriesAction },
  { name: 'summary gap days', setting: SUMMARY_GAP_DAYS, action: setSummaryGapDaysAction },
])('$name', ({ setting, action }) => {
  it('reads the default until one is stored', () => {
    expect(getNumericSetting(setting)).toBe(setting.default);
  });

  it('stores what the action is given within the range', async () => {
    const res = await action({ value: setting.max });
    expect(res.validationErrors).toBeUndefined();
    expect(getNumericSetting(setting)).toBe(setting.max);
  });

  it('refuses a value outside the range', async () => {
    const res = await action({ value: setting.max + 1 });
    expect(res.validationErrors).toBeDefined();
    expect(getNumericSetting(setting)).toBe(setting.max);
  });

  it('clamps and rounds what it stores', () => {
    setNumericSetting(setting, setting.min - 5);
    expect(getNumericSetting(setting)).toBe(setting.min);
    setNumericSetting(setting, setting.min + 0.6);
    expect(getNumericSetting(setting)).toBe(setting.min + 1);
  });

  it('reads a stored row out of range as the nearest bound, and junk as the default', () => {
    storeRaw(setting.key, String(setting.max + 100));
    expect(getNumericSetting(setting)).toBe(setting.max);
    storeRaw(setting.key, 'sok');
    expect(getNumericSetting(setting)).toBe(setting.default);
  });
});

describe('boolean settings', () => {
  it('reads the default until one is stored', () => {
    expect(getBooleanSetting(DICTATION_CORRECTION)).toBe(true);
    expect(getBooleanSetting({ key: 'some_off_by_default', default: false })).toBe(false);
  });

  it('reads back what was stored', () => {
    setBooleanSetting(DICTATION_CORRECTION, false);
    expect(getBooleanSetting(DICTATION_CORRECTION)).toBe(false);
    setBooleanSetting(DICTATION_CORRECTION, true);
    expect(getBooleanSetting(DICTATION_CORRECTION)).toBe(true);
  });

  it('reads a stored value that is not 1 or 0 as the default', () => {
    storeRaw(DICTATION_CORRECTION.key, 'yes');
    expect(getBooleanSetting(DICTATION_CORRECTION)).toBe(DICTATION_CORRECTION.default);
  });
});

describe.each([
  { name: 'dictation correction', setting: DICTATION_CORRECTION, action: setDictationCorrectionAction, event: 'settings.dictation_correction.set' },
])('$name action', ({ setting, action, event }) => {
  it('stores the switch and writes an audit row', async () => {
    const off = await action({ on: false });
    expect(off.serverError).toBeUndefined();
    expect(getBooleanSetting(setting)).toBe(false);
    expect(listAuditLogs({ page: 1, limit: 1 }).items[0]).toMatchObject({ event, metadata: '{"on":false}' });
    await action({ on: true });
    expect(getBooleanSetting(setting)).toBe(true);
  });

  it('refuses a value that is not a boolean', async () => {
    // @ts-expect-error: the schema must reject what the type already forbids
    const res = await action({ on: 'yes' });
    expect(res.validationErrors).toBeDefined();
  });
});

describe('dictation preview mode', () => {
  it('reads the default until one is stored', () => {
    db.delete(appSettings).run();
    expect(getChoiceSetting(DICTATION_PREVIEW)).toBe('computers');
  });

  it.each([
    ['1', 'computers'],
    ['0', 'never'],
    ['always', 'always'],
    ['computers', 'computers'],
    ['never', 'never'],
    ['bogus', 'computers'],
    ['toString', 'computers'],
  ])('reads a stored %s as %s', (stored, mode) => {
    storeRaw(DICTATION_PREVIEW.key, stored);
    expect(getChoiceSetting(DICTATION_PREVIEW)).toBe(mode);
  });

  it('reads back what was stored', () => {
    setChoiceSetting(DICTATION_PREVIEW, 'always');
    expect(getChoiceSetting(DICTATION_PREVIEW)).toBe('always');
  });

  it('stores the mode the action is given and writes an audit row', async () => {
    const res = await setDictationPreviewAction({ mode: 'never' });
    expect(res.serverError).toBeUndefined();
    expect(getChoiceSetting(DICTATION_PREVIEW)).toBe('never');
    expect(listAuditLogs({ page: 1, limit: 1 }).items[0]).toMatchObject({
      event: 'settings.dictation_preview.set',
      metadata: '{"mode":"never"}',
    });
  });

  it('refuses a value that is not one of the modes', async () => {
    // @ts-expect-error: the schema must reject what the type already forbids
    const res = await setDictationPreviewAction({ mode: '1' });
    expect(res.validationErrors).toBeDefined();
    expect(getChoiceSetting(DICTATION_PREVIEW)).toBe('never');
  });
});
