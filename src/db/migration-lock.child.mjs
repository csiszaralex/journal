// One process of the migration race in migration-lock.test.ts: migrates the
// database file it is given under the migration lock. Plain JS so that Node
// runs it directly; it loads the TypeScript module by path (type stripping).
//
// argv: <path of migration-lock.ts> <database file> <migrations folder>
import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import { pathToFileURL } from "node:url";

const [lockModule, dbPath, migrationsFolder] = process.argv.slice(2);
const { withMigrationLock } = await import(pathToFileURL(lockModule).href);

const sqlite = new Database(dbPath);
sqlite.pragma("journal_mode = WAL");
withMigrationLock(dbPath, () => migrate(drizzle(sqlite), { migrationsFolder }));
sqlite.close();
