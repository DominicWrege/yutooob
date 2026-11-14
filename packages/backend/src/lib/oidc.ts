import * as oidc from "openid-client";
import { config } from "../config.js";
import { logger } from "./logger.js";

let configuration: Promise<oidc.Configuration> | null = null;

/**
 * Discovery is cached for the process lifetime. A failed discovery is not
 * cached, so a restart of Authelia does not permanently brick sign-in.
 */
export function oidcConfiguration(): Promise<oidc.Configuration> {
  if (!configuration) {
    const clientSecret = config.oidc.clientSecret || undefined;
    const issuer = new URL(config.oidc.issuer);
    // openid-client refuses plain-http issuers unless explicitly allowed. That
    // is only ever the local fixture IdP; Authelia is always https.
    const options =
      issuer.protocol === "http:" ? { execute: [oidc.allowInsecureRequests] } : undefined;

    configuration = oidc
      .discovery(issuer, config.oidc.clientId, clientSecret, undefined, options)
      .catch((err) => {
        configuration = null;
        throw err;
      });
  }
  return configuration;
}

export const newState = oidc.randomState;
export const newNonce = oidc.randomNonce;
export const newPkceVerifier = oidc.randomPKCECodeVerifier;

/** Build the authorization request (code flow + PKCE S256). */
export async function authorizationUrl(input: {
  state: string;
  nonce: string;
  codeVerifier: string;
}): Promise<URL> {
  const cfg = await oidcConfiguration();
  const codeChallenge = await oidc.calculatePKCECodeChallenge(input.codeVerifier);

  return oidc.buildAuthorizationUrl(cfg, {
    redirect_uri: config.oidc.redirectUri,
    response_type: "code",
    scope: config.oidc.scope,
    state: input.state,
    nonce: input.nonce,
    code_challenge: codeChallenge,
    code_challenge_method: "S256",
  });
}

export interface OidcIdentity {
  issuer: string;
  subject: string;
  email?: string;
  username?: string;
  name?: string;
  groups: string[];
}

function claimString(claims: Record<string, unknown>, key: string): string | undefined {
  const value = claims[key];
  return typeof value === "string" && value.length > 0 ? value : undefined;
}

function claimGroups(claims: Record<string, unknown>): string[] {
  const value = claims.groups;
  if (Array.isArray(value)) return value.filter((g): g is string => typeof g === "string");
  return typeof value === "string" && value.length > 0 ? [value] : [];
}

/**
 * Exchange the authorization code and validate the ID token. `callbackUrl` must
 * be the URL as registered (the browser's), because openid-client derives
 * `redirect_uri` from it.
 */
export async function exchangeCallback(
  callbackUrl: URL,
  expected: { state: string; nonce: string; codeVerifier: string },
): Promise<OidcIdentity> {
  const cfg = await oidcConfiguration();

  const tokens = await oidc.authorizationCodeGrant(cfg, callbackUrl, {
    pkceCodeVerifier: expected.codeVerifier,
    expectedState: expected.state,
    expectedNonce: expected.nonce,
  });

  const idTokenClaims = tokens.claims() as unknown as Record<string, unknown> | undefined;
  if (
    !idTokenClaims ||
    typeof idTokenClaims.iss !== "string" ||
    typeof idTokenClaims.sub !== "string"
  ) {
    throw new Error("ID token is missing the iss/sub claims");
  }

  // OIDC delivers profile/email/custom claims through userinfo, not the ID
  // token. Merge them over the ID token claims; a userinfo failure must not
  // block sign-in if the ID token alone identifies the user.
  let userinfo: Record<string, unknown> = {};
  if (tokens.access_token) {
    try {
      userinfo = (await oidc.fetchUserInfo(
        cfg,
        tokens.access_token,
        idTokenClaims.sub,
      )) as unknown as Record<string, unknown>;
    } catch (err) {
      logger.warn({ err }, "userinfo request failed; using ID token claims only");
    }
  }

  const claims: Record<string, unknown> = { ...idTokenClaims, ...userinfo };

  return {
    issuer: idTokenClaims.iss,
    subject: idTokenClaims.sub,
    email: claimString(claims, "email"),
    username: claimString(claims, "preferred_username") ?? claimString(claims, "nickname"),
    name: claimString(claims, "name"),
    groups: claimGroups(claims),
  };
}
