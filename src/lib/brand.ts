/**
 * The product's name: the browser title, the notification title, the passkey's
 * relying-party name. Not translated (see the note in `@/i18n/en/auth`), and
 * free of imports so the service worker can use it too. The static
 * `public/manifest.webmanifest` spells it out on its own.
 */
export const APP_NAME = 'Journal';
