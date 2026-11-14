import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { createClient } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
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
