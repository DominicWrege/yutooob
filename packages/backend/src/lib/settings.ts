import { z } from "zod";
import { SKIP_CATEGORIES, type SponsorCategory } from "./sponsorBlock/payload.js";

/**
 * The user-facing preference document.
 *
 * It is stored as JSON in `user_settings`, mirrored to `localStorage` for
 * anonymous viewers, and validated on every write and read: a client can send
 * whatever it likes, and an old row must not be able to inject an unknown
 * category into the player.
 */
export interface UserSettings {
  sponsorBlock: {
    /** Skip segments at all. */
    enabled: boolean;
    /** Categories to skip, in canonical order. */
    categories: SponsorCategory[];
  };
}

/** Settings for a user who has never saved any. */
export function defaultSettings(): UserSettings {
  return { sponsorBlock: { enabled: true, categories: [...SKIP_CATEGORIES] } };
}

const categorySchema = z.enum([...SKIP_CATEGORIES] as [SponsorCategory, ...SponsorCategory[]]);

/**
 * Request schema. Every field has a default, so `{ sponsorBlock: {} }` is a
 * valid way to say "the defaults", and unknown keys are dropped rather than
 * rejected: a newer client's extra preference must not make an older server
 * fail a save.
 */
export const settingsBodySchema = z.object({
  sponsorBlock: z
    .object({
      enabled: z.boolean().default(true),
      categories: z.array(categorySchema).default([...SKIP_CATEGORIES]),
    })
    .default({ enabled: true, categories: [...SKIP_CATEGORIES] }),
});

/** Canonical order, deduplicated; the settings page can send any order. */
function canonicalCategories(categories: readonly SponsorCategory[]): SponsorCategory[] {
  const chosen = new Set(categories);
  return SKIP_CATEGORIES.filter((category) => chosen.has(category));
}

/** Validate untrusted settings input (a request body or stored JSON). */
export function normaliseSettings(value: unknown): UserSettings {
  const parsed = settingsBodySchema.parse(value);
  return {
    sponsorBlock: {
      enabled: parsed.sponsorBlock.enabled,
      categories: canonicalCategories(parsed.sponsorBlock.categories),
    },
  };
}

/** Stored JSON that no longer validates reads as defaults, never as an error. */
export function parseStoredSettings(json: string): UserSettings {
  try {
    return normaliseSettings(JSON.parse(json));
  } catch {
    return defaultSettings();
  }
}
