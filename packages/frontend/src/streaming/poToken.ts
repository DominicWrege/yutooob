import { api } from "@/lib/api";

/**
 * PO tokens (Proof of Origin) for SABR playback.
 *
 * The backend mints them: BotGuard needs a browser-ish environment, and the
 * token is bound to the video (not the viewer), so one cached token per video
 * serves every visitor. Fetching one here keeps the BotGuard VM out of the SPA.
 *
 * Tokens go stale, so the cache expires a little sooner than the backend's own;
 * `SabrStreamingAdapter` asks for the token on every ABR request, which lets a
 * long playback renew it without restarting the stream.
 */
const TOKEN_TTL_MS = 25 * 60 * 1000;

/**
 * How long a failed mint is remembered. The minter runs on every ABR request,
 * and a backend that cannot mint (expired BotGuard challenge, Web Anti-Abuse
 * outage) would otherwise see one expensive attempt per segment request.
 */
const MINT_FAILURE_COOLDOWN_MS = 30 * 1000;

interface CachedToken {
  token: string;
  expiresAt: number;
}

const tokens = new Map<string, CachedToken>();
const pending = new Map<string, Promise<string>>();

/** When minting last failed, so the next attempts back off instead of hammering. */
const failedAt = new Map<string, number>();

/**
 * Videos whose cached token the streaming server rejected. The next mint has to
 * come from the backend instead of this cache, and the backend has to mint a
 * fresh token rather than reuse its own cached one.
 */
const rejected = new Set<string>();

/** Videos whose renewal is on its way; a second rejection must not start another. */
const refreshing = new Set<string>();

export async function getContentPoToken(videoId: string): Promise<string> {
  const now = Date.now();
  const cached = tokens.get(videoId);
  if (cached && cached.expiresAt > now && !rejected.has(videoId)) {
    return cached.token;
  }

  const lastFailure = failedAt.get(videoId);
  if (lastFailure !== undefined && now - lastFailure < MINT_FAILURE_COOLDOWN_MS) {
    throw new Error("PO token minting is cooling down after a failure");
  }

  const existing = pending.get(videoId);
  if (existing) return existing;

  const refresh = rejected.delete(videoId);
  if (refresh) refreshing.add(videoId);
  const request = mintToken(videoId, refresh).finally(() => {
    pending.delete(videoId);
    refreshing.delete(videoId);
  });
  pending.set(videoId, request);
  return request;
}

async function mintToken(videoId: string, refresh: boolean): Promise<string> {
  try {
    const { token } = await api.get<{ token: string }>(
      `/youtube/po-token/${videoId}${refresh ? "?refresh=1" : ""}`,
    );
    failedAt.delete(videoId);
    tokens.set(videoId, { token, expiresAt: Date.now() + TOKEN_TTL_MS });
    return token;
  } catch (error) {
    failedAt.set(videoId, Date.now());
    throw error;
  }
}

/**
 * Mark a video's token as rejected by the streaming server, so the next request
 * carries a newly minted one. Rejection is per video and one-shot: minting is
 * expensive, so only the request right after the rejection refreshes it.
 */
export function rejectContentPoToken(videoId: string): void {
  // Audio and video are rejected together; both wait for the same renewal.
  if (refreshing.has(videoId)) return;
  tokens.delete(videoId);
  rejected.add(videoId);
}
