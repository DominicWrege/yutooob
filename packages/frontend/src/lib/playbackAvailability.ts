/** The subset of YouTube's playability status needed to explain a refusal. */
export interface PlayabilityStatus {
  status?: string | null;
  reason?: string | null;
}

function withFullStop(text: string): string {
  return /[.!?]$/.test(text) ? text : `${text}.`;
}

/**
 * Turn a non-playable player response into an actionable message.
 *
 * YouTube's `LOGIN_REQUIRED` is commonly a bot check on the network address the
 * backend proxy uses. Reporting that as "No SABR streaming data" hides the real
 * cause, so the reason belongs in the player overlay.
 */
export function playbackUnavailableMessage(playability?: PlayabilityStatus | null): string | null {
  const status = playability?.status?.trim();
  const reason = playability?.reason?.trim();
  if (!status || status === "OK") return null;

  if (status === "LOGIN_REQUIRED" && reason && /not a bot/i.test(reason)) {
    return `YouTube is blocking playback with a bot check: "${reason}". Try again later or from a different network.`;
  }

  if (reason) {
    return `YouTube refused playback (${status}): ${withFullStop(reason)}`;
  }
  return `YouTube refused playback (${status}).`;
}
