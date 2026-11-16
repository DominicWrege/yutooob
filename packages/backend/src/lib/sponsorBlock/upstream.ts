import { parseSkipSegments, SKIP_CATEGORIES, type SponsorSegment } from "./payload.js";

/**
 * One request to the SponsorBlock API. The result is a small closed union so
 * the cache service can decide what to store without parsing HTTP itself.
 */
export type UpstreamResult =
  /** Fresh segments (possibly none) plus the validator for the next request. */
  | { status: "found"; segments: SponsorSegment[]; etag: string | null }
  /** The cached copy is still current: revalidation restarts the fresh window. */
  | { status: "unchanged" }
  /** Upstream knows this video and has no segments for it. Cache that too. */
  | { status: "missing" }
  /** Over the instance's budget; the caller pauses all upstream traffic. */
  | { status: "rate-limited" }
  | { status: "error"; message: string };

export interface SkipSegmentsRequest {
  /** Base URL of a SponsorBlock-compatible instance, without a trailing slash. */
  apiUrl: string;
  videoId: string;
  /** ETag from the cached row; sent as `If-None-Match` when present. */
  etag?: string | null;
  userAgent: string;
  timeoutMs?: number;
  /** Injected in tests; defaults to the global `fetch`. */
  fetchImpl?: typeof fetch;
}

/** Build the request URL, including the fixed category set. */
export function skipSegmentsUrl(apiUrl: string, videoId: string): string {
  const url = new URL(`${apiUrl.replace(/\/+$/, "")}/api/skipSegments`);
  url.searchParams.set("videoID", videoId);
  url.searchParams.set("categories", JSON.stringify(SKIP_CATEGORIES));
  return url.toString();
}

function describeError(error: unknown): string {
  if (error instanceof Error) {
    return error.name === "TimeoutError" || error.name === "AbortError"
      ? "request timed out"
      : error.message;
  }
  return String(error);
}

/**
 * Fetch the segments for one video. Never throws: every failure becomes a
 * typed result, because none of them should turn a watch page into an error.
 */
export async function fetchSkipSegments(request: SkipSegmentsRequest): Promise<UpstreamResult> {
  const { apiUrl, videoId, etag, userAgent, timeoutMs = 5_000, fetchImpl = fetch } = request;

  const headers: Record<string, string> = {
    accept: "application/json",
    "user-agent": userAgent,
  };
  if (etag) headers["if-none-match"] = etag;

  let response: Response;
  try {
    response = await fetchImpl(skipSegmentsUrl(apiUrl, videoId), {
      headers,
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    return { status: "error", message: describeError(error) };
  }

  if (response.status === 304) return { status: "unchanged" };
  if (response.status === 404) return { status: "missing" };
  if (response.status === 429) return { status: "rate-limited" };
  if (!response.ok) return { status: "error", message: `HTTP ${response.status}` };

  try {
    const payload: unknown = await response.json();
    return {
      status: "found",
      segments: parseSkipSegments(payload),
      etag: response.headers.get("etag"),
    };
  } catch (error) {
    return { status: "error", message: `invalid JSON (${describeError(error)})` };
  }
}
