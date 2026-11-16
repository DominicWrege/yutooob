import { SEGMENT_CATEGORIES } from "@/lib/sponsorBlock";

/**
 * Viewer preferences.
 *
 * Anonymous viewers keep this document in `localStorage`; a signed-in account
 * stores the same shape server-side and the settings store swaps between the
 * two. The backend validates the same fields on save, so a tampered document
 * can only ever choose a subset of the real categories.
 */
export interface SponsorBlockPreferences {
  /** Skip segments at all. */
  enabled: boolean;
  /** Category ids to skip, in canonical order. */
  categories: string[];
}

export interface Preferences {
  sponsorBlock: SponsorBlockPreferences;
}

/** Versioned: a future incompatible shape can be ignored instead of misread. */
export const SETTINGS_STORAGE_KEY = "yutooob.settings.v1";

/** Category ids in the order the settings page shows them. */
export const SETTING_CATEGORIES: readonly string[] = SEGMENT_CATEGORIES.map(
  (category) => category.id,
);

export function defaultPreferences(): Preferences {
  return { sponsorBlock: { enabled: true, categories: [...SETTING_CATEGORIES] } };
}

/** Canonical order, deduplicated; whatever order a caller used is ignored. */
export function canonicalCategories(categories: readonly string[]): string[] {
  const chosen = new Set(categories);
  return SETTING_CATEGORIES.filter((id) => chosen.has(id));
}

/**
 * Coerce anything (localStorage JSON, an API response, a partial document)
 * into valid preferences. Unknown keys are ignored and a malformed value falls
 * back to the default for that field, so one bad preference cannot break the
 * rest.
 */
export function normalisePreferences(value: unknown): Preferences {
  const source = (value ?? {}) as { sponsorBlock?: unknown };
  const sponsorBlock = (source.sponsorBlock ?? {}) as { enabled?: unknown; categories?: unknown };

  return {
    sponsorBlock: {
      enabled: typeof sponsorBlock.enabled === "boolean" ? sponsorBlock.enabled : true,
      categories: Array.isArray(sponsorBlock.categories)
        ? canonicalCategories(
            sponsorBlock.categories.filter(
              (category): category is string => typeof category === "string",
            ),
          )
        : [...SETTING_CATEGORIES],
    },
  };
}

/** This browser's saved preferences, or null when none were saved. */
export function readLocalPreferences(): Preferences | null {
  try {
    const stored = window.localStorage.getItem(SETTINGS_STORAGE_KEY);
    return stored ? normalisePreferences(JSON.parse(stored)) : null;
  } catch {
    return null;
  }
}

export function writeLocalPreferences(preferences: Preferences): void {
  try {
    window.localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(preferences));
  } catch {
    // A full or disabled storage is not worth failing a preference change over;
    // the in-memory value still applies to this page.
  }
}
