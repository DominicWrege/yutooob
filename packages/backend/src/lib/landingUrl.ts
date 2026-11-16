/**
 * Where a visitor who is not signed in lands when they open "/".
 *
 * The default is the video that never gets old. Operators override it with
 * `LANDING_URL`, which has to be an in-app path: an absolute URL would turn the
 * landing redirect into an open redirect, and "/" itself has no view to show.
 */
export const DEFAULT_LANDING_URL = "/watch?v=dQw4w9WgXcQ";

/** True when `value` is a path the router can resolve (and not "/" itself). */
export function isValidLandingUrl(value: string): boolean {
  if (!value.startsWith("/") || value.startsWith("//")) return false;

  try {
    // Resolved against a dummy origin, so "//host" and absolute URLs are
    // rejected above while query-only values never get this far.
    return new URL(value, "http://localhost").pathname !== "/";
  } catch {
    return false;
  }
}

/**
 * Pick the configured landing path, falling back to the default when the value
 * is empty or cannot be an in-app route.
 */
export function resolveLandingUrl(configured: string | undefined): string {
  const value = configured?.trim();
  if (!value) return DEFAULT_LANDING_URL;
  return isValidLandingUrl(value) ? value : DEFAULT_LANDING_URL;
}
