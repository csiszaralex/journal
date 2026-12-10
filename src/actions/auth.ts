"use server";

import { signOut } from "@/lib/auth";

export async function signOutAction() {
  await signOut({ redirectTo: "/sign-in" });
}

export async function signOutInactiveAction() {
  await signOut({ redirectTo: "/sign-in?reason=inactivity" });
}
