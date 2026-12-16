import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getEntry, getEntryByDate } from '@/db/queries/entries';
import { listAuditLogs } from '@/db/queries/audit';
import { dictionaryFor } from '@/i18n/dictionary';

// The route runs for real against this file's in-memory database; only what
// needs a Next request scope, a push service or the model is replaced. `after`
// keeps its callbacks until runAfterTasks, as Next runs them once the response
// is done (catching what they throw), and the notes writer is a spy.
const afterTasks: (() => unknown)[] = [];
vi.mock('next/server', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/server')>()),
  after: vi.fn((task: () => unknown) => {
    afterTasks.push(task);
  }),
}));
/** Runs the queued `after` callbacks and returns what each threw, if anything. */
function runAfterTasks(): unknown[] {
  return afterTasks.splice(0).flatMap((task) => {
    try {
      task();
      return [];
    } catch (err) {
      return [err];
    }
  });
}
vi.mock('@/lib/ai-notes-runner', () => ({ updateProfileNotes: vi.fn(async () => {}) }));
vi.mock('@/lib/auth', () => ({ auth: vi.fn(async () => ({ user: { id: 'u1' } })) }));
vi.mock('@/i18n/request', () => ({ getDict: async () => dictionaryFor('en'), getLocale: async () => 'en' }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@/lib/push', () => ({ dismissNotificationsForDate: vi.fn(async () => {}) }));

const { POST } = await import('./route');
const { after } = await import('next/server');
const { revalidatePath } = await import('next/cache');
const { dismissNotificationsForDate } = await import('@/lib/push');
const { updateProfileNotes } = await import('@/lib/ai-notes-runner');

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
  vi.mocked(updateProfileNotes).mockClear();
  afterTasks.length = 0;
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
    expect(updateProfileNotes).not.toHaveBeenCalled();
    runAfterTasks();
    expect(updateProfileNotes).toHaveBeenCalledWith(getEntry(body.id), 'en');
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
    runAfterTasks();
    expect(updateProfileNotes).toHaveBeenCalledWith(getEntry(existing.id), 'en');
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
    expect(afterTasks).toEqual([]);
  });

  it('answers 200 with the entry saved even when the notes writer throws', async () => {
    vi.mocked(updateProfileNotes).mockImplementationOnce(() => {
      throw new Error('kitalalt hiba');
    });
    const res = await sync({ action: 'createEntry', payload: payload({ entry_date: '2026-05-20' }) });
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body.ok).toBe(true);
    expect(runAfterTasks()).toHaveLength(1);
    expect(getEntry(body.id)?.version.entry_date).toBe('2026-05-20');
  });

  it('answers 200 with the entry saved even when registering the writer throws, and logs only the name', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(after).mockImplementationOnce(() => {
      throw Object.assign(new Error('kitalalt titok'), { name: 'AfterError' });
    });
    const res = await sync({ action: 'createEntry', payload: payload({ entry_date: '2026-05-21' }) });
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body.ok).toBe(true);
    expect(getEntry(body.id)?.version.entry_date).toBe('2026-05-21');
    expect(error).toHaveBeenCalledWith('[sync/after]', 'AfterError');
    error.mockRestore();
  });
});
