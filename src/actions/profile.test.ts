import { beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from '@/db/client';
import { applyNoteOps, listLiveNotes, listNotesWithEvents } from '@/db/queries/ai-notes';
import { listAuditLogs } from '@/db/queries/audit';
import { listProfileFacts } from '@/db/queries/profile';
import { aiProfileNoteEvents, aiProfileNotes, profileVersions, userProfileFacts } from '@/db/schema';
import { dictionaryFor } from '@/i18n/dictionary';

// The profile actions run for real against this file's in-memory database;
// only the request scope is replaced.
vi.mock('@/lib/auth', () => ({ requireUserId: async () => 'u1' }));
vi.mock('@/i18n/request', () => ({ getDict: async () => dictionaryFor('en') }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));

const { addProfileFactAction, deleteAiNoteAction, moveAiNoteAction, updateProfileFactAction } = await import('./profile');

const d = dictionaryFor('en');
const ctx = { entryVersionId: null, aiCallId: null, now: 1_800_000_000_000 };

beforeEach(() => {
  db.delete(aiProfileNoteEvents).run();
  db.delete(aiProfileNotes).run();
  db.delete(profileVersions).run();
  db.delete(userProfileFacts).run();
});

function addNote(kind: 'value' | 'asking', text: string) {
  applyNoteOps([{ op: 'add', kind, text, reason: 'why' }], ctx);
  return listLiveNotes().find((n) => n.text === text)!;
}

describe('AI note actions', () => {
  it('refuses to move an asking note and changes nothing', async () => {
    const note = addNote('asking', 'Ask about the garden');
    const res = await moveAiNoteAction({ id: note.id });
    expect(res.serverError).toBe(d.profile.aiNotes.cannotMove);
    expect(listLiveNotes().map((n) => n.id)).toEqual([note.id]);
    expect(listNotesWithEvents().live.find((n) => n.id === note.id)?.events).toHaveLength(1);
    expect(listProfileFacts()).toEqual([]);
  });

  it('moves a value note into the facts and logs it', async () => {
    const note = addNote('value', 'Values quiet mornings');
    const res = await moveAiNoteAction({ id: note.id });
    expect(res.serverError).toBeUndefined();
    expect(listProfileFacts().map((f) => f.text)).toEqual(['Values quiet mornings']);
    expect(listLiveNotes()).toEqual([]);
    expect(listAuditLogs({ page: 1, limit: 1 }).items[0]).toMatchObject({ event: 'profile.ai_note.move' });
  });

  it('deletes a note, and reports a note that is already gone', async () => {
    const note = addNote('value', 'Runs on weekends');
    expect((await deleteAiNoteAction({ id: note.id })).serverError).toBeUndefined();
    expect(listLiveNotes()).toEqual([]);
    expect(listAuditLogs({ page: 1, limit: 1 }).items[0]).toMatchObject({ event: 'profile.ai_note.delete' });
    expect((await deleteAiNoteAction({ id: note.id })).serverError).toBe(d.profile.aiNotes.gone);
    expect((await moveAiNoteAction({ id: note.id })).serverError).toBe(d.profile.aiNotes.gone);
  });
});

describe('profile fact actions', () => {
  it('answers an empty fact with the localized message and stores a padded one trimmed', async () => {
    expect((await addProfileFactAction({ text: '   ' })).serverError).toBe(d.profile.facts.empty);
    expect(listProfileFacts()).toEqual([]);
    const added = await addProfileFactAction({ text: '  Kitalalt teny.  ' });
    expect(added.data?.text).toBe('Kitalalt teny.');
    const id = added.data!.id;
    expect((await updateProfileFactAction({ id, text: '' })).serverError).toBe(d.profile.facts.empty);
    expect(listProfileFacts().map((f) => f.text)).toEqual(['Kitalalt teny.']);
  });
});
