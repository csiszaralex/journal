import { isLocale, type Locale } from '@/i18n/locales';
import { clampSetting, type NumericSetting } from '@/lib/numeric-setting';
import { eq } from 'drizzle-orm';
import { db } from '../client';
import { appSettings, authAuthenticators } from '../schema';

function getSetting(key: string, fallback: string): string {
  const row = db.select().from(appSettings).where(eq(appSettings.key, key)).get();
  return row?.value ?? fallback;
}

function setSetting(key: string, value: string): void {
  db.insert(appSettings)
    .values({ key, value })
    .onConflictDoUpdate({ target: appSettings.key, set: { value } })
    .run();
}

/**
 * The toggle in Settings. Defaults to OFF: the sign-in page is reachable by
 * anyone who knows the URL, and the one address allowed to register is public
 * knowledge (it is the author of every commit in this repository), so an open
 * registration form is all that stands between a stranger and the journal.
 * Bootstrapping a first passkey does not depend on it — see isRegistrationAllowed,
 * which also says why the toggle rarely has anything left to allow.
 */
export function getRegistrationEnabled(): boolean {
  return getSetting('registration_enabled', 'false') === 'true';
}

/**
 * Whether the sign-in page may enrol a new passkey right now.
 *
 * With no passkey registered there is nobody who could turn the toggle on, so
 * an empty authenticator table opens registration by itself — that is how a
 * fresh install gets its first passkey. Once a passkey exists the toggle
 * governs, and it is off unless deliberately enabled.
 *
 * Auth.js decides too, and more narrowly: signed out, it registers a passkey
 * only for an email with no `user` row yet (inferWebAuthnOptions in
 * @auth/core). The signIn callback admits ALLOWED_EMAIL alone, whose row exists
 * as soon as its first passkey does; so with the toggle on, the sign-in form is
 * shown but refused. Further passkeys are added signed in, from the sessions
 * page, which does not go through here.
 *
 * Losing every passkey is therefore a lockout, not a reopened door: the owner's
 * row outlives its passkeys. The app never gets there by itself, as
 * deletePasskeyAction refuses to delete the last one. The way out is deleting
 * the owner's `user` row (its accounts, sessions and passkeys cascade; journal
 * data is not tied to it), after which the next registration starts afresh.
 */
export function isRegistrationAllowed(): boolean {
  const anyPasskey = db.select({ id: authAuthenticators.credentialID }).from(authAuthenticators).get();
  return !anyPasskey || getRegistrationEnabled();
}

export function setRegistrationEnabled(enabled: boolean): void {
  setSetting('registration_enabled', enabled ? 'true' : 'false');
}

/**
 * A numeric setting's stored value, or its default. A stored row outside the
 * range (an older range, a hand edit) reads as the nearest bound, and one that
 * is not a number at all as the default.
 */
export function getNumericSetting(setting: NumericSetting): number {
  const n = Number.parseInt(getSetting(setting.key, String(setting.default)), 10);
  if (Number.isNaN(n)) return setting.default;
  return clampSetting(setting, n);
}

export function setNumericSetting(setting: NumericSetting, value: number): void {
  setSetting(setting.key, String(clampSetting(setting, value)));
}

/**
 * The chosen language, or null if nobody has chosen one.
 *
 * The null is the point: it is what lets an unconfigured install fall back to
 * the browser's `Accept-Language` instead of to a constant, so this cannot
 * collapse into `getSetting('locale', DEFAULT_LOCALE)`. An unrecognised stored
 * value is treated as unset rather than as an error — the row is data, and a
 * language that no longer exists should not break every page.
 */
export function getStoredLocale(): Locale | null {
  const value = getSetting('locale', '');
  return isLocale(value) ? value : null;
}

export function setLocale(locale: Locale): void {
  setSetting('locale', locale);
}
