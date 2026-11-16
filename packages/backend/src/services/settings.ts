import { eq } from "drizzle-orm";
import { db } from "../db/index.js";
import { userSettings, type UserSettingsRow } from "../db/schema.js";
import {
  defaultSettings,
  normaliseSettings,
  parseStoredSettings,
  type UserSettings,
} from "../lib/settings.js";

async function readRow(userId: number): Promise<UserSettingsRow | null> {
  const [row] = await db
    .select()
    .from(userSettings)
    .where(eq(userSettings.userId, userId))
    .limit(1);
  return row ?? null;
}

/** The signed-in user's preferences, or the defaults when never saved. */
export async function getUserSettings(userId: number): Promise<UserSettings> {
  const row = await readRow(userId);
  return row ? parseStoredSettings(row.settings) : defaultSettings();
}

/** Validate and store preferences, replacing whatever was there. */
export async function saveUserSettings(userId: number, input: unknown): Promise<UserSettings> {
  const settings = normaliseSettings(input);
  const updatedAt = new Date().toISOString();

  await db
    .insert(userSettings)
    .values({ userId, settings: JSON.stringify(settings), updatedAt })
    .onConflictDoUpdate({
      target: userSettings.userId,
      set: { settings: JSON.stringify(settings), updatedAt },
    });

  return settings;
}
