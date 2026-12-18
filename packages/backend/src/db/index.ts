import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Database } from "bun:sqlite";
import { drizzle as drizzleBunSqlite } from "drizzle-orm/bun-sqlite";
import { migrate as migrateBunSqlite } from "drizzle-orm/bun-sqlite/migrator";
import type { BunSQLiteDatabase } from "drizzle-orm/bun-sqlite";
import type { LibSQLDatabase } from "drizzle-orm/libsql";
import { config } from "../config.js";
import * as schema from "./schema.js";

function resolveDatabaseUrl(databasePath: string): string {
  // Pass through explicit libSQL/Turso URLs (e.g. "file:...", "libsql://...").
  if (/^(file|libsql|https?):/.test(databasePath)) return databasePath;

  const absolutePath = resolve(databasePath);
  mkdirSync(dirname(absolutePath), { recursive: true });
  return `file:${absolutePath}`;
}

function resolveDatabaseFile(databasePath: string): string {
  if (/^(libsql|https?):/.test(databasePath)) {
    throw new Error("YUTOOOB_DB_DRIVER=bun-sqlite only supports local database files");
  }

  const absolutePath = resolve(
    databasePath.startsWith("file:") ? databasePath.slice("file:".length) : databasePath,
  );
  mkdirSync(dirname(absolutePath), { recursive: true });
  return absolutePath;
}

type Db = LibSQLDatabase<typeof schema>;

/** The committed SQL migrations, next to the package root in both src and dist. */
const MIGRATIONS_FOLDER = fileURLToPath(new URL("../../drizzle", import.meta.url));

// Bun's Android build has no libSQL native addon, and local mode needs only
// SQLite, so it can use Bun's built-in driver. Every other deployment keeps
// libSQL (including its local-file and remote URL support).
const useBunSqlite = process.env.YUTOOOB_DB_DRIVER === "bun-sqlite";

let db: Db;
let runMigrations: (database: Db) => Promise<void>;

if (useBunSqlite) {
  const sqlite = new Database(resolveDatabaseFile(config.databasePath));
  const bunDb = drizzleBunSqlite(sqlite, { schema });
  db = bunDb as unknown as Db;
  runMigrations = async (database) => {
    migrateBunSqlite(database as unknown as BunSQLiteDatabase<typeof schema>, {
      migrationsFolder: MIGRATIONS_FOLDER,
    });
  };
} else {
  const [{ createClient }, { drizzle }, { migrate }] = await Promise.all([
    import("@libsql/client"),
    import("drizzle-orm/libsql"),
    import("drizzle-orm/libsql/migrator"),
  ]);
  const client = createClient({ url: resolveDatabaseUrl(config.databasePath) });
  db = drizzle(client, { schema });
  runMigrations = (database) => migrate(database, { migrationsFolder: MIGRATIONS_FOLDER });
}

export { db };
export type { Db };

/**
 * Apply pending migrations. Development uses `drizzle-kit push`; a container
 * starts against an empty volume, so it migrates instead.
 */
export async function migrateToLatest(): Promise<void> {
  await runMigrations(db);
}
