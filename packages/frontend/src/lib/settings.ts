import { SEGMENT_CATEGORIES } from "@/lib/sponsorBlock";

/**
 * Viewer preferences.
 *
 * Anonymous viewers keep this document in `localStorage`; a signed-in account
 * stores the same shape server-side and the settings store swaps between the
 * two. The backend validates the same fields on save, so a tampered document
 * can only ever choose a valid subset of the real choices.
 */
export interface SponsorBlockPreferences {
  /** Skip segments at all. */
  enabled: boolean;
  /** Category ids to skip, in canonical order. */
  categories: string[];
}

/** Defaults applied when a video starts playing. */
export interface PlayerDefaults {
  /** "auto", or a height cap such as "720p". */
  quality: string;
  /** "off", "auto" (the video's own default track) or a language code. */
  subtitles: string;
  /** "original" or a language code. */
  audio: string;
  /** Playback speed, a multiple of 0.25 between 0.25 and 2. */
  playbackRate: number;
  /** Flip the picture horizontally. */
  mirror: boolean;
  /** Loop the current video. */
  loop: boolean;
  /** Start playing as soon as the video is ready. */
  autoplay: boolean;
  /** Show the related videos shelf below the player. */
  relatedVideos: boolean;
  /** Player control layout: the original bar or the Dominik variant. */
  style: PlayerStyle;
}

export interface Preferences {
  sponsorBlock: SponsorBlockPreferences;
  player: PlayerDefaults;
}

/** Versioned: a future incompatible shape can be ignored instead of misread. */
export const SETTINGS_STORAGE_KEY = "yutooob.settings.v1";

/** Category ids in the order the settings page shows them. */
export const SETTING_CATEGORIES: readonly string[] = SEGMENT_CATEGORIES.map(
  (category) => category.id,
);

/** Quality caps the settings page offers; `auto` lets Shaka decide. */
export const QUALITY_PREFERENCES = ["auto", "1080p", "720p", "480p", "360p"] as const;

export const PLAYER_STYLES = ["standard", "dominik"] as const;
export type PlayerStyle = (typeof PLAYER_STYLES)[number];

/** Playback speeds, in the 0.25 steps the player menu uses. */
export const PLAYBACK_SPEEDS = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2] as const;

/**
 * Languages offered for the subtitle and audio defaults. A manifest can carry
 * anything; these are the ones worth a menu entry, and any other tag still
 * round-trips untouched.
 */
export const SETTINGS_LANGUAGES = [
  { code: "en", label: "English" },
  { code: "de", label: "German" },
  { code: "fr", label: "French" },
  { code: "es", label: "Spanish" },
  { code: "it", label: "Italian" },
  { code: "pt", label: "Portuguese" },
  { code: "nl", label: "Dutch" },
  { code: "pl", label: "Polish" },
  { code: "sv", label: "Swedish" },
  { code: "da", label: "Danish" },
  { code: "fi", label: "Finnish" },
  { code: "ru", label: "Russian" },
  { code: "uk", label: "Ukrainian" },
  { code: "cs", label: "Czech" },
  { code: "tr", label: "Turkish" },
  { code: "ar", label: "Arabic" },
  { code: "hi", label: "Hindi" },
  { code: "ja", label: "Japanese" },
  { code: "ko", label: "Korean" },
  { code: "zh", label: "Chinese" },
] as const;

/** `en`, `pt-BR`, … — the same shape the backend accepts. */
const LANGUAGE_PATTERN = /^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/;

function isQuality(value: unknown): value is string {
  return typeof value === "string" && (QUALITY_PREFERENCES as readonly string[]).includes(value);
}

function isLanguage(value: unknown): value is string {
  return typeof value === "string" && LANGUAGE_PATTERN.test(value);
}

function normalisePlaybackRate(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return 1;
  // Snap to the ladder the player offers, and keep it in range.
  const snapped = Math.round(value * 4) / 4;
  return Math.min(2, Math.max(0.25, snapped));
}

export function defaultPreferences(): Preferences {
  return {
    sponsorBlock: { enabled: true, categories: [...SETTING_CATEGORIES] },
    player: {
      quality: "auto",
      subtitles: "off",
      audio: "original",
      playbackRate: 1,
      mirror: false,
      loop: false,
      autoplay: true,
      relatedVideos: true,
      style: "standard",
    },
  };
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
  const source = (value ?? {}) as { sponsorBlock?: unknown; player?: unknown };

  const sponsorBlock = (source.sponsorBlock ?? {}) as { enabled?: unknown; categories?: unknown };
  const player = (source.player ?? {}) as {
    quality?: unknown;
    subtitles?: unknown;
    audio?: unknown;
    playbackRate?: unknown;
    mirror?: unknown;
    loop?: unknown;
    autoplay?: unknown;
    relatedVideos?: unknown;
    style?: unknown;
  };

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
    player: {
      quality: isQuality(player.quality) ? player.quality : "auto",
      subtitles:
        player.subtitles === "off" || player.subtitles === "auto" || isLanguage(player.subtitles)
          ? player.subtitles
          : "off",
      audio: player.audio === "original" || isLanguage(player.audio) ? player.audio : "original",
      playbackRate: normalisePlaybackRate(player.playbackRate),
      mirror: player.mirror === true,
      loop: player.loop === true,
      autoplay: player.autoplay !== false,
      relatedVideos: player.relatedVideos !== false,
      style: player.style === "dominik" ? "dominik" : "standard",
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
