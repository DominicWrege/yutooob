/**
 * Cache freshness for a SponsorBlock row.
 *
 * Ages are measured from the last time upstream *confirmed* the row, so a
 * `304 Not Modified` revalidation restarts the fresh window just like a `200`:
 * the data is exactly as current as the ETag says it is.
 */
export type CacheState = "fresh" | "stale" | "expired";

/**
 * Classify a row by age.
 *
 * - `fresh` — inside the TTL: serve it and do not touch upstream.
 * - `stale` — inside the stale window: serve it immediately and revalidate in
 *   the background.
 * - `expired` — beyond the stale window: revalidate before answering, though a
 *   failed revalidation still serves the old data rather than an error.
 *
 * A stale window shorter than the TTL is treated as equal to it; callers clamp
 * the configuration, this stays total so a bad value cannot invert the bands.
 */
export function cacheState(ageMs: number, ttlMs: number, staleMs: number): CacheState {
  if (ageMs < ttlMs) return "fresh";
  if (ageMs < Math.max(staleMs, ttlMs)) return "stale";
  return "expired";
}
