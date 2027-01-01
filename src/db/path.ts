import { env } from "@/env";

/**
 * The SQLite file the app opens, parsed from DATABASE_URL (`file:` stripped).
 * Kept apart from client.ts, which opens the connection on import, so code that
 * only needs the location (the audio store next to it) does not open it.
 * `:memory:` under the tests (vitest.config.ts sets `file::memory:`).
 */
export const DB_PATH = (env.DATABASE_URL ?? "file:./data/journal.db").replace("file:", "");
