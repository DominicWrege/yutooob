import type { SponsorSegment } from "@/types";

/**
 * Pure segment-selection rules, kept out of the composable so they can be
 * exercised without a player. The backend guarantees the ordering and the
 * shape; this module decides the moment to jump and explains the category.
 */

/** The categories the server serves, with the copy the settings page shows. */
export const SEGMENT_CATEGORIES = [
  {
    id: "sponsor",
    label: "Sponsor",
    description: "Paid promotion, sponsor reads and product placements.",
  },
  {
    id: "selfpromo",
    label: "Self-promo",
    description: "Merch, Patreon and other unpaid promotion of the creator's own work.",
  },
  {
    id: "interaction",
    label: "Interaction reminder",
    description: '"Like and subscribe" and other engagement reminders.',
  },
  {
    id: "intro",
    label: "Intro",
    description: "Opening animation or title sequence.",
  },
  {
    id: "outro",
    label: "Outro",
    description: "End cards and credits.",
  },
] as const;

/** Plain-language names for the toast, not SponsorBlock's identifiers. */
const CATEGORY_LABELS: Record<string, string> = Object.fromEntries(
  SEGMENT_CATEGORIES.map((category) => [category.id, category.label.toLowerCase()]),
);

/**
 * How far before a segment's start playback already counts as inside it. A
 * segment boundary is not sample-exact, and seeking a fraction early is what
 * makes the skip feel instant rather than "one word late".
 */
export const SKIP_LEAD_SECONDS = 0.15;

/** Stable key for the "viewer chose to watch this" set. */
export function segmentKey(segment: SponsorSegment): string {
  return segment.uuid || `${segment.category}:${segment.start}-${segment.end}`;
}

/** "Skipped intro", "Skipped self-promo", …; unknown categories stay generic. */
export function segmentLabel(segment: SponsorSegment): string {
  return CATEGORY_LABELS[segment.category] ?? "segment";
}

/**
 * The segment playback has entered, or null when there is nothing to skip.
 *
 * Segments the viewer undid are never offered again: they asked to watch that
 * one and a skip loop that overrides them would be indistinguishable from a
 * broken player. `segments` is ordered by start, so the scan can stop as soon
 * as it is past `time`.
 */
export function findSkipTarget(
  segments: readonly SponsorSegment[],
  time: number,
  undone: ReadonlySet<string>,
): SponsorSegment | null {
  for (const segment of segments) {
    if (segment.start > time + SKIP_LEAD_SECONDS) break;
    if (time >= segment.end) continue;
    if (undone.has(segmentKey(segment))) continue;
    return segment;
  }
  return null;
}
