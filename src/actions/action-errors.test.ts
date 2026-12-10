import { describe, expect, it, vi } from 'vitest';
import { db } from '@/db/client';
import { authSessions, authUsers } from '@/db/schema';
import { sessionHandle } from '@/db/queries/sessions';
import { getOrCreateTag } from '@/db/queries/tags';
import { getOrCreateEmotion } from '@/db/queries/emotions';
import { dictionaryFor } from '@/i18n/dictionary';

// A refusal the person can act on reaches them in their language; anything
// else stays behind the generic message. The actions run for real against this
// file's in-memory database; only the request scope is replaced.
vi.mock('@/lib/auth', () => ({
  requireUserId: async () => 'u1',
  auth: async () => ({ user: { id: 'u1' } }),
}));
vi.mock('@/i18n/request', () => ({ getDict: async () => dictionaryFor('en') }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('next/headers', () => ({ headers: async () => new Headers({ host: 'localhost:3000' }) }));
vi.mock('@/lib/session-token', () => ({ getCurrentSessionToken: async () => 'tok-current' }));

const { deleteSessionAction, renameSessionAction } = await import('./sessions');
const { deletePasskeyAction, renamePasskeyAction, verifyPasskeyRegistrationAction } = await import(
  './passkeys'
);
const { updateTagAction } = await import('./tags');
const { updateEmotionAction } = await import('./emotions');

const d = dictionaryFor('en');
const expires = new Date(Date.now() + 86_400_000);
db.insert(authUsers).values({ id: 'u1', email: 'kitalalt@example.test' }).run();
db.insert(authSessions).values({ sessionToken: 'tok-current', userId: 'u1', expires }).run();

describe('sessions', () => {
  it('says why the current session cannot be revoked', async () => {
    const res = await deleteSessionAction({ handle: sessionHandle('tok-current') });
    expect(res.serverError).toBe(d.sessions.active.revokeDisabledTitle);
  });

  it('says the session is gone', async () => {
    const handle = sessionHandle('tok-nincs');
    expect((await deleteSessionAction({ handle })).serverError).toBe(d.errors.action.sessionNotFound);
    expect((await renameSessionAction({ handle, name: 'Laptop' })).serverError).toBe(
      d.errors.action.sessionNotFound,
    );
  });
});

describe('passkeys', () => {
  it('says why the last passkey cannot be deleted', async () => {
    const res = await deletePasskeyAction({ credentialID: 'nincs' });
    expect(res.serverError).toBe(d.sessions.passkeys.deleteDisabledTitle);
  });

  it('says the passkey is gone', async () => {
    const res = await renamePasskeyAction({ credentialID: 'nincs', name: 'Telefon' });
    expect(res.serverError).toBe(d.errors.action.passkeyNotFound);
  });

  it('asks to start over when no registration is pending', async () => {
    const res = await verifyPasskeyRegistrationAction({
      response: {
        id: 'x',
        rawId: 'x',
        type: 'public-key',
        clientExtensionResults: {},
        response: { clientDataJSON: 'x', attestationObject: 'x' },
      },
    } as Parameters<typeof verifyPasskeyRegistrationAction>[0]);
    expect(res.serverError).toBe(d.errors.action.passkeyRegistrationExpired);
  });
});

describe('taxonomy renames', () => {
  it('names the tag that already holds the name', async () => {
    getOrCreateTag('Seta');
    const futas = getOrCreateTag('Futas');
    const res = await updateTagAction({ id: futas.id, display_name: 'Seta', name: 'seta', color: '#112233' });
    expect(res.serverError).toBe(d.errors.action.nameConflict.tag('Seta'));
  });

  it('names the emotion that already holds the name', async () => {
    getOrCreateEmotion('Nyugalom');
    const orom = getOrCreateEmotion('Orom');
    const res = await updateEmotionAction({
      id: orom.id,
      display_name: 'Nyugalom',
      name: 'nyugalom',
      color: '#112233',
      emoji: null,
    });
    expect(res.serverError).toBe(d.errors.action.nameConflict.emotion('Nyugalom'));
  });
});
