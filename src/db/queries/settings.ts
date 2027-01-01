import type { BooleanSetting } from '@/lib/boolean-setting';
import type { ChoiceSetting } from '@/lib/choice-setting';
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
 * Whether the sign-in page may enrol a new passkey: only while no passkey
 * exists at all. That is how a fresh install gets its first one. After that
 * the sign-in page only signs in. The page is reachable by anyone, and the one
 * address allowed to register is public knowledge (it is the author of every
 * commit in this repository), so an open registration form would be all that
 * stands between a stranger and the journal. Further passkeys are added signed
 * in, from the sessions page, which does not go through here.
 *
 * There used to be a Settings toggle that could reopen registration. It never
 * could in practice: signed out, Auth.js registers a passkey only for an email
 * with no `user` row yet (inferWebAuthnOptions in @auth/core), and the owner's
 * row exists as soon as its first passkey does.
 *
 * Losing every passkey is therefore a lockout, not a reopened door: the owner's
 * row outlives its passkeys. The app never gets there by itself, as
 * deletePasskeyAction refuses to delete the last one. The way out is deleting
 * the owner's `user` row (its accounts, sessions and passkeys cascade; journal
 * data is not tied to it), after which the next registration starts afresh.
 * Moving the journal to a new ALLOWED_EMAIL goes the same way: delete the old
 * owner's row, and the new address can register.
 */
export function isRegistrationAllowed(): boolean {
  const anyPasskey = db.select({ id: authAuthenticators.credentialID }).from(authAuthenticators).get();
  return !anyPasskey;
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

/** A boolean setting, stored as '1' or '0'. Anything else reads as the default. */
export function getBooleanSetting(setting: BooleanSetting): boolean {
  const value = getSetting(setting.key, setting.default ? '1' : '0');
  if (value === '1') return true;
  if (value === '0') return false;
  return setting.default;
}

export function setBooleanSetting(setting: BooleanSetting, value: boolean): void {
  setSetting(setting.key, value ? '1' : '0');
}

/**
 * A choice setting's stored value. A value that is not a choice is read through
 * the setting's `legacy` map, and failing that as the default.
 */
export function getChoiceSetting<V extends string>(setting: ChoiceSetting<V>): V {
  const value = getSetting(setting.key, setting.default);
  const choice = setting.values.find((v) => v === value);
  if (choice !== undefined) return choice;
  const { legacy } = setting;
  return legacy && Object.hasOwn(legacy, value) ? legacy[value] : setting.default;
}

export function setChoiceSetting<V extends string>(setting: ChoiceSetting<V>, value: V): void {
  setSetting(setting.key, value);
}
