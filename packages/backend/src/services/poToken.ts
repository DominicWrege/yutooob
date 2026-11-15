import { JSDOM } from "jsdom";
import { BotGuardClient } from "bgutils-js/botguard";
import { WebPoMinter } from "bgutils-js/webpo";
import type { WebPoSignalOutput } from "bgutils-js/shared-types";
import { getHeaders, parseLooseJSON, USER_AGENT } from "bgutils-js/utils";
import { logger } from "../lib/logger.js";

/**
 * PO tokens (Proof of Origin) for SABR playback.
 *
 * YouTube answers a SABR request without a token with a short
 * `streamProtectionStatus: 2` part and no media, so protected videos cannot
 * play at all. Minting a token means running Google's BotGuard VM and
 * exchanging its snapshot for an integrity token at the Web Anti-Abuse API,
 * then minting a token bound to the video id.
 *
 * Two details decide whether the streaming server accepts the result:
 *
 * - The challenge has to come from a YouTube *watch page*: its `window.ytAtN`
 *   payload, together with that page's `ytcfg`. A challenge fetched through
 *   `/youtubei/v1/att/get` produces tokens the server always treats as a cold
 *   start, i.e. `streamProtectionStatus` never leaves 2.
 * - BotGuard reads its `EVENT_ID` from `yt.config_`, so the page's config has
 *   to be installed on the global object before the VM runs.
 *
 * The VM needs a browser-ish global scope, so it runs against a jsdom window in
 * this process rather than in every visitor's browser: the result is
 * content-bound, not user-bound, and therefore cacheable and shareable.
 */

/** Public web key YouTube's own player uses for the Web Anti-Abuse API. */
const WAA_REQUEST_KEY = "O43z0dpjhgX20SCx4KAo";

/** Refresh the minting machinery before the integrity token's own lifetime. */
const REFRESH_AFTER_MS = 55 * 60 * 1000;

/** Tokens are cheap to keep and bound to one video each. */
const TOKEN_TTL_MS = 30 * 60 * 1000;
const TOKEN_CACHE_LIMIT = 200;

interface CachedToken {
  token: string;
  expiresAt: number;
}

interface Challenge {
  /** The watch page's `ytcfg`, which BotGuard reads as `yt.config_`. */
  config: Record<string, unknown>;
  globalName: string;
  program: string;
  interpreterUrl: string;
}

interface Minter {
  mint(videoId: string): Promise<string>;
  expiresAt: number;
}

const tokens = new Map<string, CachedToken>();
let minter: Minter | null = null;
let minterPromise: Promise<Minter> | null = null;
let dom: JSDOM | null = null;

/**
 * BotGuard's interpreter expects a browser global scope. jsdom supplies one;
 * the globals stay assigned because the mint function closes over the VM.
 */
function ensureBrowserGlobals(): JSDOM {
  if (dom) return dom;

  dom = new JSDOM("<!DOCTYPE html><html><head></head><body></body></html>", {
    url: "https://www.youtube.com/",
    referrer: "https://www.youtube.com/",
    resources: {
      userAgent: USER_AGENT,
    },
  });

  Object.assign(globalThis, {
    window: dom.window,
    document: dom.window.document,
    location: dom.window.location,
    origin: dom.window.origin,
  });
  if (!Reflect.has(globalThis, "navigator")) {
    Object.defineProperty(globalThis, "navigator", { value: dom.window.navigator });
  }

  return dom;
}

/**
 * Read a video's watch page and pull out the attestation challenge and the
 * `ytcfg` it was issued with. Both are only usable together.
 */
async function fetchChallenge(videoId: string): Promise<Challenge> {
  const response = await fetch(`https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}`, {
    headers: {
      accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
      "accept-language": "en-US,en;q=0.9",
      "user-agent": USER_AGENT,
    },
  });

  if (!response.ok) {
    throw new Error(`YouTube watch page answered ${response.status}`);
  }
  const html = await response.text();

  const configText = html.match(/ytcfg\.set\(({.+?})\);/s)?.[1];
  if (!configText) throw new Error("YouTube watch page carries no ytcfg");

  // The page hands BotGuard its challenge as `window.ytAtN({'R': '<json>'})`.
  const attestationText = html.match(/window\.ytAtN\(\s*({[\s\S]*?})\s*\)/)?.[1];
  if (!attestationText) throw new Error("YouTube watch page carries no attestation challenge");

  const attestation = parseLooseJSON(attestationText) as any;
  const challenge = attestation?.R?.bgChallenge;
  const interpreterUrl =
    challenge?.interpreterUrl?.privateDoNotAccessOrElseTrustedResourceUrlWrappedValue;
  if (!challenge?.program || !challenge?.globalName || !interpreterUrl) {
    throw new Error("YouTube watch page's attestation challenge is incomplete");
  }

  return {
    config: JSON.parse(configText),
    globalName: String(challenge.globalName),
    program: String(challenge.program),
    interpreterUrl: interpreterUrl.startsWith("//") ? `https:${interpreterUrl}` : interpreterUrl,
  };
}

async function generateIntegrityToken(botguardResponse: string): Promise<any> {
  const response = await fetch("https://www.youtube.com/api/jnn/v1/GenerateIT", {
    method: "POST",
    headers: getHeaders() as Record<string, string>,
    body: JSON.stringify([WAA_REQUEST_KEY, botguardResponse]),
  });

  if (!response.ok) {
    throw new Error(`Web Anti-Abuse API answered ${response.status}`);
  }
  return response.json();
}

async function createMinter(videoId: string): Promise<Minter> {
  const page = ensureBrowserGlobals();
  const challenge = await fetchChallenge(videoId);

  // The interpreter is evaluated in this realm, so the page config has to be
  // installed before it runs: BotGuard reads `yt.config_.EVENT_ID` from it.
  const config = { config_: challenge.config };
  Object.assign(globalThis, { yt: config });
  (page.window as any).yt = config;

  const interpreter = await fetch(challenge.interpreterUrl);
  if (!interpreter.ok) {
    throw new Error(`Could not load the BotGuard interpreter (${interpreter.status})`);
  }
  new Function(await interpreter.text())();

  const botGuard = await BotGuardClient.create({
    program: challenge.program,
    globalName: challenge.globalName,
    globalObject: globalThis,
  });

  // BotGuard fills this array with a function that produces the minter.
  const webPoSignalOutput: WebPoSignalOutput = [];
  const botguardResponse = await botGuard.snapshot({ webPoSignalOutput });

  const integrity = await generateIntegrityToken(botguardResponse);
  const [integrityToken, estimatedTtlSecs, mintRefreshThreshold, websafeFallbackToken] = integrity;
  if (!integrityToken) {
    throw new Error("Web Anti-Abuse API returned no integrity token");
  }

  const webPoMinter = await WebPoMinter.create(
    { integrityToken, estimatedTtlSecs, mintRefreshThreshold, websafeFallbackToken },
    webPoSignalOutput,
  );

  const ttlMs =
    Number.isFinite(estimatedTtlSecs) && estimatedTtlSecs > 0
      ? Math.min(estimatedTtlSecs * 1000, REFRESH_AFTER_MS)
      : REFRESH_AFTER_MS;

  return {
    mint: (contentId: string) => webPoMinter.mintAsWebsafeString(contentId),
    expiresAt: Date.now() + ttlMs,
  };
}

async function getMinter(videoId: string): Promise<Minter> {
  if (minter && minter.expiresAt > Date.now()) return minter;

  if (!minterPromise) {
    minterPromise = createMinter(videoId)
      .then((created) => {
        minter = created;
        return created;
      })
      .catch((error) => {
        // Do not cache failures: a later request may succeed.
        minterPromise = null;
        throw error;
      })
      .finally(() => {
        minterPromise = null;
      });
  }

  return minterPromise;
}

function pruneTokens(now: number): void {
  for (const [videoId, cached] of tokens) {
    if (cached.expiresAt <= now) tokens.delete(videoId);
  }
  while (tokens.size >= TOKEN_CACHE_LIMIT) {
    const oldest = tokens.keys().next().value;
    if (oldest === undefined) break;
    tokens.delete(oldest);
  }
}

/**
 * Mint (or reuse) the content-bound PO token for one video. Returns null when
 * minting is unavailable; playback of unprotected videos still works then.
 *
 * `refresh` drops the cached token first. The player asks for that when the
 * streaming server rejects the attestation: reusing the same token would keep
 * being rejected, and only a newly minted one can recover the session.
 */
export async function getPoToken(
  videoId: string,
  options: { refresh?: boolean } = {},
): Promise<string | null> {
  const now = Date.now();
  if (options.refresh) tokens.delete(videoId);
  const cached = tokens.get(videoId);
  if (cached && cached.expiresAt > now) return cached.token;

  try {
    const minting = await getMinter(videoId);
    const token = await minting.mint(videoId);

    pruneTokens(now);
    tokens.set(videoId, { token, expiresAt: now + TOKEN_TTL_MS });
    return token;
  } catch (err) {
    logger.warn({ err, videoId }, "PO token minting failed");
    return null;
  }
}
