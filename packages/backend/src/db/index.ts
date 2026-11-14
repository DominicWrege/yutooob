import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createClient } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
import { migrate } from "drizzle-orm/libsql/migrator";
import { config } from "../config.js";
import * as schema from "./schema.js";

function resolveDatabaseUrl(databasePath: string): string {
  // Pass through explicit libSQL/Turso URLs (e.g. "file:...", "libsql://...").
  if (/^(file|libsql|https?):/.test(databasePath)) return databasePath;

  const absolutePath = resolve(databasePath);
  mkdirSync(dirname(absolutePath), { recursive: true });
  return `file:${absolutePath}`;
}

export const client = createClient({ url: resolveDatabaseUrl(config.databasePath) });

export const db = drizzle(client, { schema });

export type Db = typeof db;

/** The committed SQL migrations, next to the package root in both src and dist. */
const MIGRATIONS_FOLDER = fileURLToPath(new URL("../../drizzle", import.meta.url));

/**
 * Apply pending migrations. Development uses `drizzle-kit push`; a container
 * starts against an empty volume, so it migrates instead.
 */
export async function migrateToLatest(): Promise<void> {
  await migrate(db, { migrationsFolder: MIGRATIONS_FOLDER });
}
