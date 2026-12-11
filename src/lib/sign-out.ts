// The two ways a session ends on this device, each clearing what it must first.
// Every sign-out button goes through here, so none can skip the cleanup.

import { signOutAction, signOutInactiveAction } from '@/actions/auth';
import { clearPrivateDeviceData } from '@/lib/offline';

/** A sign-out the user asked for: everything private goes, drafts included. */
export async function signOutManually() {
  await clearPrivateDeviceData({ keepDrafts: false });
  await signOutAction();
}

/**
 * The inactivity sign-out. Drafts stay, as half-written text is not lost to
 * it, and the sign-in page sends the user back to the page they were on.
 */
export async function signOutForInactivity() {
  await clearPrivateDeviceData({ keepDrafts: true });
  await signOutInactiveAction(window.location.pathname + window.location.search);
}
