/**
 * SponsorBlock payload normalisation.
 *
 * `GET /api/skipSegments?videoID=…` answers with an array of video entries,
 * each carrying its segments. The shape is crowd-maintained and anyone can
 * submit to it, so nothing here is trusted: every field is validated, bad
 * ranges are dropped, and only the fields Yutooob needs are kept.
 *
 * The same validation runs on the way back out of SQLite: a row that was
 * written by an older version (or corrupted on disk) must not be able to sneak
 * a malformed range into a `currentTime` assignment.
 */

/**
 * Categories Yutooob skips. `preview` and `filler` are deliberately absent:
 * a formula preview or a short pause is content people often want, so the
 * server neither caches nor serves them.
 */
export const SKIP_CATEGORIES = ["sponsor", "selfpromo", "interaction", "intro", "outro"] as const;

export type SponsorCategory = (typeof SKIP_CATEGORIES)[number];

/** One skippable range, in seconds from the start of the video. */
export interface SponsorSegment {
  uuid: string;
  category: SponsorCategory;
  start: number;
  end: number;
  votes: number;
  locked: boolean;
}

/** Shorter ranges are submission noise, not something worth a seek. */
const MIN_SEGMENT_SECONDS = 0.5;
/** Ceiling on one response, so a hostile payload cannot bloat the cache. */
const MAX_SEGMENTS = 500;

function isCategory(value: unknown): value is SponsorCategory {
  return typeof value === "string" && (SKIP_CATEGORIES as readonly string[]).includes(value);
}

function finite(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function round(seconds: number): number {
  return Math.round(seconds * 1000) / 1000;
}

/** Validate one segment object in either the upstream or the cached shape. */
function parseSegment(value: unknown): SponsorSegment | null {
  if (!value || typeof value !== "object") return null;
  const raw = value as Record<string, unknown>;

  const category = raw.category;
  if (!isCategory(category)) return null;

  // `actionType: "poi"` marks a highlight to jump *to*, not a range to skip
  // past; only "skip" (the default) is a seek target.
  if (typeof raw.actionType === "string" && raw.actionType !== "skip") return null;

  // Upstream sends `segment: [start, end]`; a cached row holds the normalised
  // `start`/`end` pair. Accept both so one validator covers both directions.
  const range = Array.isArray(raw.segment) ? raw.segment : null;
  const start = finite(range ? range[0] : raw.start);
  const end = finite(range ? range[1] : raw.end);
  if (start === null || end === null) return null;
  if (start < 0 || end <= start || end - start < MIN_SEGMENT_SECONDS) return null;

  const uuid =
    typeof raw.uuid === "string" && raw.uuid.length > 0
      ? raw.uuid
      : typeof raw.UUID === "string" && raw.UUID.length > 0
        ? raw.UUID
        : `${category}:${start}-${end}`;

  return {
    uuid,
    category,
    start: round(start),
    end: round(end),
    votes: finite(raw.votes) ?? 0,
    locked: raw.locked === true,
  };
}

/** Order, deduplicate and bound a validated segment list. */
function finalise(segments: SponsorSegment[]): SponsorSegment[] {
  const byUuid = new Map<string, SponsorSegment>();
  for (const segment of segments) byUuid.set(segment.uuid, segment);

  return [...byUuid.values()].sort((a, b) => a.start - b.start).slice(0, MAX_SEGMENTS);
}

/**
 * Normalise a `skipSegments` response. Unknown categories, non-skip action
 * types, malformed ranges and duplicates are discarded.
 */
export function parseSkipSegments(payload: unknown): SponsorSegment[] {
  if (!Array.isArray(payload)) return [];

  const segments: SponsorSegment[] = [];
  for (const entry of payload) {
    if (!entry || typeof entry !== "object") continue;
    const rawSegments = (entry as { segments?: unknown }).segments;
    if (!Array.isArray(rawSegments)) continue;
    for (const raw of rawSegments) {
      const segment = parseSegment(raw);
      if (segment) segments.push(segment);
    }
  }

  return finalise(segments);
}

/** Read a cached `segments` column back. A corrupt row reads as "none". */
export function parseCachedSegments(json: string): SponsorSegment[] {
  try {
    const parsed: unknown = JSON.parse(json);
    if (!Array.isArray(parsed)) return [];
    const segments: SponsorSegment[] = [];
    for (const raw of parsed) {
      const segment = parseSegment(raw);
      if (segment) segments.push(segment);
    }
    return finalise(segments);
  } catch {
    return [];
  }
}
