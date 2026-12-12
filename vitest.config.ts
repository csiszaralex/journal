import { resolve } from 'node:path';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    // Mirrors "paths" in tsconfig.json.
    alias: { '@': resolve(import.meta.dirname, 'src') },
  },
  test: {
    include: ['src/**/*.test.ts'],
    env: {
      // src/db/client.ts migrates whatever this names when it is imported, and
      // Vitest gives every test file its own module graph: each file that
      // touches the database gets a fresh, fully migrated in-memory one.
      DATABASE_URL: 'file::memory:',
      // The app's env schema wants secrets the tests never use.
      SKIP_ENV_VALIDATION: '1',
      // An invented key: the reminder token (src/lib/reminder-token.ts) signs
      // with AUTH_SECRET and refuses to sign without one.
      AUTH_SECRET: 'kitalalt-teszt-titok',
      // A zone with daylight saving time, so that date arithmetic which parses
      // yyyy-MM-dd at local midnight meets a 23- and a 25-hour day on CI too
      // (CI runs in UTC, which has neither).
      TZ: 'Europe/Budapest',
    },
  },
});
