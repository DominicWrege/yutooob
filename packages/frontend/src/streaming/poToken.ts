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

interface CachedToken {
  token: string;
  expiresAt: number;
}

const tokens = new Map<string, CachedToken>();

export async function getContentPoToken(videoId: string): Promise<string> {
  const now = Date.now();
  const cached = tokens.get(videoId);
  if (cached && cached.expiresAt > now) return cached.token;

  const { token } = await api.get<{ token: string }>(`/youtube/po-token/${videoId}`);
  tokens.set(videoId, { token, expiresAt: now + TOKEN_TTL_MS });
  return token;
}
