import { describe, expect, it, vi } from 'vitest';
import { listAuditLogs } from '@/db/queries/audit';
import { createEntry, getEntry, updateEntry } from '@/db/queries/entries';
import { listTemplates } from '@/db/queries/templates';
import { dictionaryFor } from '@/i18n/dictionary';

// The entry and template actions run for real against this file's in-memory
// database; only the request scope is replaced. The session check can be
// switched off for one call to see the refusal every action shares.
const requireUserId = vi.fn(async () => 'u1');
vi.mock('@/lib/auth', () => ({ requireUserId: () => requireUserId() }));
vi.mock('@/i18n/request', () => ({ getDict: async () => dictionaryFor('en') }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));

const { softDeleteEntryAction, rollbackVersionAction } = await import('./entries');
const { createTemplateAction, updateTemplateAction, deleteTemplateAction } = await import(
  './templates'
);

const d = dictionaryFor('en');

function lastAudit() {
  return listAuditLogs({ page: 1, limit: 1 }).items[0];
}

describe('entry actions', () => {
  it('rolls an entry back to an earlier version', async () => {
    const entry = createEntry({ entry_date: '2026-04-01', text: 'Elso.' });
    updateEntry(entry.id, { text: 'Masodik.', tag_ids: [], emotion_ids: [], qa_pairs: [] });
    const res = await rollbackVersionAction({ entryId: entry.id, versionNumber: 1 });
    expect(res.serverError).toBeUndefined();
    expect(getEntry(entry.id)?.version.text).toBe('Elso.');
    expect(lastAudit()).toMatchObject({ event: 'entry.rollback' });
  });

  it('deletes an entry', async () => {
    const entry = createEntry({ entry_date: '2026-04-02', text: 'Torlendo.' });
    const res = await softDeleteEntryAction({ id: entry.id });
    expect(res.serverError).toBeUndefined();
    expect(getEntry(entry.id)?.deleted_at).not.toBeNull();
    expect(lastAudit()).toMatchObject({ event: 'entry.delete' });
  });
});

describe('template actions', () => {
  it('creates, updates and deletes a template', async () => {
    const created = await createTemplateAction({ name: 'Reggel', text: 'Mi a terv?', default_mood: 3 });
    expect(created.serverError).toBeUndefined();
    const [template] = listTemplates();
    expect(template).toMatchObject({ name: 'Reggel', default_mood: 3, default_energy: null });

    await updateTemplateAction({ id: template.id, name: 'Este', text: '', default_energy: 4 });
    expect(listTemplates()[0]).toMatchObject({ name: 'Este', default_mood: null, default_energy: 4 });

    await deleteTemplateAction({ id: template.id });
    expect(listTemplates()).toEqual([]);
  });

  it('reports a nameless template in the person’s language', async () => {
    const res = await createTemplateAction({ name: '', text: '' });
    expect(res.validationErrors?.name?._errors).toEqual([d.errors.validation.templateNameRequired]);
    expect(listTemplates()).toEqual([]);
  });
});

describe('without a session', () => {
  it.each([
    ['delete entry', () => softDeleteEntryAction({ id: 'x' })],
    ['rollback', () => rollbackVersionAction({ entryId: 'x', versionNumber: 1 })],
    ['create template', () => createTemplateAction({ name: 'X', text: '' })],
    ['update template', () => updateTemplateAction({ id: 'x', name: 'X', text: '' })],
    ['delete template', () => deleteTemplateAction({ id: 'x' })],
  ])('%s is refused', async (_name, call) => {
    requireUserId.mockRejectedValueOnce(new Error('Unauthorized'));
    expect((await call()).serverError).toBe('Unauthorized');
  });
});
