import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getEntry, getEntryByDate } from '@/db/queries/entries';
import { listAuditLogs } from '@/db/queries/audit';
import { dictionaryFor } from '@/i18n/dictionary';

// The route runs for real against this file's in-memory database; only what
// needs a Next request scope or a push service is replaced.
vi.mock('@/lib/auth', () => ({ auth: vi.fn(async () => ({ user: { id: 'u1' } })) }));
vi.mock('@/i18n/request', () => ({ getDict: async () => dictionaryFor('en') }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@/lib/push', () => ({ dismissNotificationsForDate: vi.fn(async () => {}) }));

const { POST } = await import('./route');
const { revalidatePath } = await import('next/cache');
const { dismissNotificationsForDate } = await import('@/lib/push');

function sync(body: unknown) {
  return POST(
    new NextRequest('http://localhost:3000/api/sync', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'sec-fetch-site': 'same-origin' },
      body: JSON.stringify(body),
    }),
  );
}

const payload = (extra: Record<string, unknown> = {}) => ({
  entry_date: '2026-05-01',
  text: 'Kitalalt.',
  tags: '["Seta"]',
  emotions: '[]',
  kind: 'daily',
  ...extra,
});

function lastAudit() {
  return listAuditLogs({ page: 1, limit: 1 }).items[0];
}

beforeEach(() => {
  vi.mocked(revalidatePath).mockClear();
  vi.mocked(dismissNotificationsForDate).mockClear();
});

describe('POST /api/sync', () => {
  it('creates a daily entry, refreshes the home page and closes that day’s reminder', async () => {
    const res = await sync({ action: 'createEntry', clientId: 'c1', payload: payload() });
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body.ok).toBe(true);
    expect(getEntry(body.id)?.version).toMatchObject({ text: 'Kitalalt.', tags: [{ name: 'seta' }] });
    expect(vi.mocked(revalidatePath).mock.calls).toEqual([['/']]);
    expect(dismissNotificationsForDate).toHaveBeenCalledWith('2026-05-01');
    expect(lastAudit()).toMatchObject({ event: 'entry.create' });
  });

  it('turns a second create for the same day into an update of that entry', async () => {
    const existing = getEntryByDate('2026-05-01')!;
    const res = await sync({
      action: 'createEntry',
      clientId: 'c2',
      payload: payload({ text: 'Utogondolat.' }),
    });
    expect(await res.json()).toEqual({ ok: true, id: existing.id });
    expect(getEntry(existing.id)?.version).toMatchObject({ version_number: 2, text: 'Utogondolat.' });
    expect(vi.mocked(revalidatePath).mock.calls).toEqual([['/'], [`/entry/${existing.id}`]]);
    expect(dismissNotificationsForDate).toHaveBeenCalledWith('2026-05-01');
    expect(lastAudit()).toMatchObject({ event: 'entry.update' });
  });

  it('updates an entry and clears the questions the form left out', async () => {
    const existing = getEntryByDate('2026-05-01')!;
    await sync({
      action: 'updateEntry',
      payload: payload({
        entry_id: existing.id,
        qa_pairs: [{ position: 0, question: 'Mi volt jo?', answer: 'A seta.' }],
      }),
    });
    expect(getEntry(existing.id)?.version.qa_pairs).toHaveLength(1);

    vi.mocked(revalidatePath).mockClear();
    const res = await sync({ action: 'updateEntry', payload: payload({ entry_id: existing.id }) });
    expect(res.status).toBe(200);
    expect(getEntry(existing.id)?.version).toMatchObject({ version_number: 4, qa_pairs: [] });
    expect(vi.mocked(revalidatePath).mock.calls).toEqual([['/'], [`/entry/${existing.id}`]]);
  });

  it('does not close the reminder for a summary', async () => {
    const res = await sync({
      action: 'createEntry',
      payload: payload({ entry_date: '2026-05-09', kind: 'summary', period_start: '2026-05-02' }),
    });
    expect(res.status).toBe(200);
    expect(dismissNotificationsForDate).not.toHaveBeenCalled();
  });

  it('refuses an invalid payload without retry, and an unknown entry', async () => {
    const bad = await sync({ action: 'createEntry', payload: payload({ entry_date: 'tegnap' }) });
    expect(bad.status).toBe(422);
    expect((await bad.json()).noRetry).toBe(true);
    const missing = await sync({ action: 'updateEntry', payload: payload({ entry_id: 'nincs' }) });
    expect(missing.status).toBe(404);
  });
});
