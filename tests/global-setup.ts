import { execFileSync } from "node:child_process";

/**
 * Start every run from a clean schema. The backend talks to SQLite through
 * Drizzle, and the tables come from `drizzle-kit push` rather than a runtime
 * migrator, so the test harness has to apply them before the servers start.
 */
export default function globalSetup(): void {
  const databasePath = process.env.TEST_DATABASE_PATH || "/tmp/yutooob-test.db";

  // Deliberately do NOT delete the file: the backend may already hold it open,
  // and replacing it yields SQLITE_READONLY_DBMOVED. push is idempotent.
  execFileSync(
    "pnpm",
    ["-C", "packages/backend", "exec", "drizzle-kit", "push", "--force"],
    {
      stdio: "inherit",
      env: { ...process.env, DATABASE_PATH: databasePath },
    },
  );
}
