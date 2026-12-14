import { db } from '@/db/client';
import { logAudit } from '@/db/queries/audit';
import { isRegistrationAllowed } from '@/db/queries/settings';
import {
  authAccounts,
  authAuthenticators,
  authSessions,
  authUsers,
  authVerificationTokens,
} from '@/db/schema';
import { env } from '@/env';
import { friendlyNameFromUA } from '@/lib/user-agent';
import { REQUEST_PATH_HEADER, signInPathFor } from '@/lib/return-path';
import { DrizzleAdapter } from '@auth/drizzle-adapter';
import { and, eq } from 'drizzle-orm';
import NextAuth from 'next-auth';
import { redirect } from 'next/navigation';
import { cache } from 'react';
import Passkey from 'next-auth/providers/passkey';
import { headers } from 'next/headers';

const baseAdapter = DrizzleAdapter(db, {
  usersTable: authUsers,
  accountsTable: authAccounts,
  sessionsTable: authSessions,
  verificationTokensTable: authVerificationTokens,
  authenticatorsTable: authAuthenticators,
});

const adapter: typeof baseAdapter = {
  ...baseAdapter,
  async createSession(session) {
    const created = await baseAdapter.createSession!(session);
    try {
      const ua = (await headers()).get('user-agent');
      db.update(authSessions)
        .set({
          userAgent: ua,
          name: friendlyNameFromUA(ua),
          createdAt: new Date(),
        })
        .where(eq(authSessions.sessionToken, session.sessionToken))
        .run();
    } catch {
      // headers() unavailable outside request scope — leave defaults
    }
    return created;
  },
  async createAuthenticator(authenticator) {
    const created = await baseAdapter.createAuthenticator!(authenticator);
    try {
      const ua = (await headers()).get('user-agent');
      db.update(authAuthenticators)
        .set({
          name: friendlyNameFromUA(ua),
          createdAt: new Date(),
        })
        .where(eq(authAuthenticators.credentialID, authenticator.credentialID))
        .run();
    } catch {
      // headers() unavailable outside request scope — leave defaults
    }
    return created;
  },
};

// How long a session survives unused on the server. The 30-minute idle rule in
// InactivityTimer runs only while the app is open; this one holds for a token
// that leaves the device. Every auth() call extends the database row once per
// SESSION_UPDATE_AGE_S, so a day of use keeps it alive.
const SESSION_IDLE_MAX_AGE_S = 24 * 60 * 60;
const SESSION_UPDATE_AGE_S = 60 * 60;
// The cookie's own lifetime, and so the longest a session lasts however much
// it is used: auth() in pages and route handlers reads the session but drops
// the refreshed cookie, so the cookie keeps the expiry it got at sign-in.
const SESSION_COOKIE_MAX_AGE_S = 7 * 24 * 60 * 60;

export const { handlers, auth, signIn, signOut } = NextAuth({
  adapter,
  providers: [Passkey],
  experimental: { enableWebAuthn: true },
  session: {
    strategy: 'database',
    maxAge: SESSION_IDLE_MAX_AGE_S,
    updateAge: SESSION_UPDATE_AGE_S,
  },
  pages: {
    signIn: '/sign-in',
    error: '/sign-in',
  },
  callbacks: {
    signIn({ user }) {
      if (user.email !== env.ALLOWED_EMAIL) return false;

      // New registration = no existing authenticators for this email. Enrolling
      // one is allowed only while the journal has no passkey at all (see
      // isRegistrationAllowed).
      const hasAuthenticator = db
        .select({ id: authAuthenticators.credentialID })
        .from(authAuthenticators)
        .innerJoin(authUsers, eq(authUsers.id, authAuthenticators.userId))
        .where(and(eq(authUsers.email, user.email)))
        .get();
      if (!hasAuthenticator && !isRegistrationAllowed()) return false;

      return true;
    },
  },
  events: {
    createUser({ user }) {
      logAudit('auth.register', { user_id: user.id, email: user.email });
    },
    signIn({ user, isNewUser }) {
      if (!isNewUser) {
        logAudit('auth.login', { user_id: user.id, email: user.email });
      }
    },
    signOut() {
      logAudit('auth.logout');
    },
  },
  cookies: {
    sessionToken: {
      options: {
        httpOnly: true,
        secure: process.env.NODE_ENV === 'production',
        sameSite: 'lax' as const,
        maxAge: SESSION_COOKIE_MAX_AGE_S,
      },
    },
  },
});

// One session lookup per request, shared by the layout and the page.
const getSession = cache(() => auth());

export async function requireUserId(): Promise<string> {
  const session = await getSession();
  if (!session?.user?.id) throw new Error('Unauthorized');
  return session.user.id;
}

// Every page under (app) calls this before it reads any data. The layout's
// check is not enough: Next renders the page segment alongside the layout, so
// an RSC request without a session would still carry the page's data
// (node_modules/next/dist/docs/app/guides/authentication.md, "Layouts and
// auth checks"). scripts/check-page-guards.sh keeps every page calling it.
// Without a session it sends the user to sign-in with the page to come back to
// (the path src/proxy.ts put in REQUEST_PATH_HEADER).
export async function requirePageSession(): Promise<string> {
  const session = await getSession();
  if (!session?.user?.id) redirect(signInPathFor((await headers()).get(REQUEST_PATH_HEADER)));
  return session.user.id;
}
