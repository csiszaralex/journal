import { createHash } from "node:crypto";
import { and, desc, eq, gt } from "drizzle-orm";
import { db } from "../client";
import { authSessions } from "../schema";

// The session token is the bearer credential behind the httpOnly cookie, so it
// never goes to the client. The sessions page identifies a session by this
// handle instead, and resolveSessionToken maps it back on the server.
export function sessionHandle(sessionToken: string): string {
  return createHash("sha256").update(sessionToken).digest("hex");
}

type SessionRecord = {
  sessionToken: string;
  name: string | null;
  userAgent: string | null;
  createdAt: Date | null;
  expires: Date;
};

export type SessionRow = Omit<SessionRecord, "sessionToken"> & { handle: string };

function listLiveSessions(userId: string): SessionRecord[] {
  return db
    .select({
      sessionToken: authSessions.sessionToken,
      name: authSessions.name,
      userAgent: authSessions.userAgent,
      createdAt: authSessions.createdAt,
      expires: authSessions.expires,
    })
    .from(authSessions)
    .where(
      and(
        eq(authSessions.userId, userId),
        gt(authSessions.expires, new Date()),
      ),
    )
    .orderBy(desc(authSessions.expires))
    .all();
}

export function listSessionsForUser(userId: string): SessionRow[] {
  return listLiveSessions(userId).map(({ sessionToken, ...rest }) => ({
    ...rest,
    handle: sessionHandle(sessionToken),
  }));
}

// Only the user's own live sessions are candidates, so a handle can never
// reach another user's session.
export function resolveSessionToken(handle: string, userId: string): string | null {
  return (
    listLiveSessions(userId).find((s) => sessionHandle(s.sessionToken) === handle)
      ?.sessionToken ?? null
  );
}

export function renameSession(
  sessionToken: string,
  userId: string,
  name: string,
): boolean {
  const result = db
    .update(authSessions)
    .set({ name })
    .where(
      and(
        eq(authSessions.sessionToken, sessionToken),
        eq(authSessions.userId, userId),
      ),
    )
    .run();
  return result.changes > 0;
}

export function deleteSession(sessionToken: string, userId: string): boolean {
  const result = db
    .delete(authSessions)
    .where(
      and(
        eq(authSessions.sessionToken, sessionToken),
        eq(authSessions.userId, userId),
      ),
    )
    .run();
  return result.changes > 0;
}
