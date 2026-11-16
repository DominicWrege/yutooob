import { api } from "@/lib/api";

/**
 * Client-side defaults for the public configuration the backend owns. Mirrors
 * the backend's own fallbacks so "/" still redirects when `/api/config` is
 * unreachable.
 */
export const DEFAULT_LANDING_URL = "/watch?v=dQw4w9WgXcQ";

export interface ClientConfig {
  /** In-app path a signed-out visitor is sent to when they open "/". */
  landingUrl: string;
  /** Public switches the player consults; sponsorBlock.enabled gates skipping. */
  sponsorBlock?: { enabled: boolean };
}

const FALLBACK: ClientConfig = {
  landingUrl: DEFAULT_LANDING_URL,
  // An unreachable config means unknown, not disabled: the endpoint answers
  // with an empty list when the server has skipping turned off anyway.
  sponsorBlock: { enabled: true },
};

let pending: Promise<ClientConfig> | null = null;

/**
 * Load the public configuration once per page load. The landing redirect runs
 * on the first navigation, so a failed fetch must not strand the visitor on
 * "/": it logs and falls back to the defaults.
 */
export function loadClientConfig(): Promise<ClientConfig> {
  if (!pending) {
    pending = api.get<ClientConfig>("/config").catch((error) => {
      console.warn("[Config] Could not load client configuration; using defaults", error);
      return FALLBACK;
    });
  }
  return pending;
}
