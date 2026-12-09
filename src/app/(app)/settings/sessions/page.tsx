export const dynamic = "force-dynamic";

import { requirePageSession } from "@/lib/auth";
import { listSessionsForUser, sessionHandle } from "@/db/queries/sessions";
import { getCurrentSessionToken } from "@/lib/session-token";
import { listPasskeysForUser } from "@/db/queries/passkeys";
import { formatInAppTZ } from "@/lib/date";
import { getDict } from "@/i18n/request";
import { SessionsClient } from "@/components/journal/SessionsClient";

export default async function SessionsPage() {
  const userId = await requirePageSession();
  const d = await getDict();

  const currentToken = await getCurrentSessionToken();
  const currentHandle = currentToken ? sessionHandle(currentToken) : null;

  // Rendered in the journal's zone, not the server's: these are the times the
  // reader recognises as when they signed in. The pattern and the locale both
  // come from the dictionary — the locale was missing, which spelled any month
  // or weekday name in English whatever the language setting said.
  const fmt = (at: Date | null | undefined): string | null =>
    at ? formatInAppTZ(at, d.dates.timestamp, d.dates.locale) : null;

  const sessions = listSessionsForUser(userId).map((s) => ({
    handle: s.handle,
    name: s.name,
    userAgent: s.userAgent,
    createdAt: fmt(s.createdAt),
    expires: fmt(s.expires) ?? "—",
    isCurrent: s.handle === currentHandle,
  }));

  const passkeys = listPasskeysForUser(userId).map((p) => ({
    credentialID: p.credentialID,
    name: p.name,
    credentialDeviceType: p.credentialDeviceType,
    credentialBackedUp: p.credentialBackedUp,
    createdAt: fmt(p.createdAt),
  }));

  return (
    <>
      <h1 className="text-xl font-semibold tracking-tight">{d.sessions.title}</h1>
      <SessionsClient sessions={sessions} passkeys={passkeys} />
    </>
  );
}
