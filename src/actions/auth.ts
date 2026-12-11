"use server";

import { signOut } from "@/lib/auth";
import { safeReturnPath } from "@/lib/inactivity";

export async function signOutAction() {
  await signOut({ redirectTo: "/sign-in" });
}

/**
 * The inactivity sign-out. `returnTo` is the page the user was on; the sign-in
 * page sends them back there. It comes from the client, so only a path on this
 * site is passed on.
 */
export async function signOutInactiveAction(returnTo?: string) {
  const from = safeReturnPath(returnTo);
  const query = new URLSearchParams({ reason: "inactivity" });
  if (from) query.set("from", from);
  await signOut({ redirectTo: `/sign-in?${query}` });
}
