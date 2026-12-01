/**
 * What to do with a SABR/UMP response that carried no media.
 *
 * The streaming server answers a request it will not serve with policy parts
 * only. Which part decides how the client must react:
 *
 * - `SABR_ERROR` — the request is broken; don't retry it as-is.
 * - `SABR_REDIRECT` / `SABR_CONTEXT_UPDATE` — the SABR adapter's response
 *   interceptor follows it up (new streaming URL / new context) and re-requests;
 *   the player gets an empty response for that one request.
 * - `RELOAD_PLAYER_RESPONSE` — the server wants a *new* player response (fresh
 *   streaming URL and ustreamer config) before it serves media again. The
 *   player adapter has to reload the playback context and rebuild the request;
 *   handing the empty response to Shaka instead is what surfaced as
 *   `MP4_SIDX_WRONG_BOX_TYPE` (3004) on an index request.
 * - `STREAM_PROTECTION_STATUS` 2 (pending) or 3 (rejected) — the server is
 *   waiting for a *fresh* PO token. Retrying the same request would resend the
 *   same stale token, which is exactly how a playback ends up in code 1002
 *   ("SABR server sent no segment") with a stream protection status of 2.
 * - `NEXT_REQUEST_POLICY.backoffTimeMs` — come back later; the request is fine.
 *
 * Kept apart from the player adapter so the rules are testable without Shaka.
 */

/** Server statuses that ask for a newly minted PO token. */
export const ATTESTATION_PENDING = 2;
export const ATTESTATION_REJECTED = 3;

export interface SabrEmptyResponseState {
  /** The response carried a `SABR_ERROR`. */
  serverError: boolean;
  /** A SABR request (not a plain UMP download). */
  isSabr: boolean;
  /** `STREAM_PROTECTION_STATUS.status`, when the part was present. */
  protectionStatus?: number | null;
  redirect: boolean;
  contextUpdate: boolean;
  reloadPlaybackContext: boolean;
  /** `NEXT_REQUEST_POLICY.backoffTimeMs`, when the part was present. */
  backoffMs?: number | null;
}

export type SabrEmptyResponseOutcome =
  /** Fail the request; the stream is broken. */
  | { kind: "server-error" }
  /** Follow the server's redirect, then request again. */
  | { kind: "redirect" }
  /** Store the sent context, then request again. */
  | { kind: "context-update" }
  /** Reload the player response, then rebuild and resend the request. */
  | { kind: "reload" }
  /** Renew the PO token, rebuild the request and retry (after `delayMs`, if any). */
  | { kind: "attestation"; status: number; delayMs?: number }
  /** Sleep and retry the same request. */
  | { kind: "backoff"; delayMs: number }
  /** Nothing to go on: report an empty response. */
  | { kind: "empty" };

export function classifySabrEmptyResponse(state: SabrEmptyResponseState): SabrEmptyResponseOutcome {
  // A broken request is not fixed by attestation; and the SABR adapter follows
  // redirects and context updates itself, which can be the first step of a
  // re-attestation, so all of them come before the protection status below.
  if (state.serverError) return { kind: "server-error" };

  if (state.isSabr) {
    if (state.redirect) return { kind: "redirect" };
    if (state.contextUpdate) return { kind: "context-update" };
    // A reloaded player response carries a new streaming URL and ustreamer
    // config. The adapter cannot apply that on its own, and an empty response
    // handed to Shaka kills the stream at the next index parse, so this needs
    // its own outcome.
    if (state.reloadPlaybackContext) return { kind: "reload" };
  }

  const status = state.protectionStatus ?? null;
  if (status === ATTESTATION_PENDING || status === ATTESTATION_REJECTED) {
    const delayMs = state.backoffMs && state.backoffMs > 0 ? state.backoffMs : undefined;
    return { kind: "attestation", status, delayMs };
  }

  if (state.backoffMs && state.backoffMs > 0) return { kind: "backoff", delayMs: state.backoffMs };

  return { kind: "empty" };
}
