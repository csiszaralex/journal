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
    },
  },
});
