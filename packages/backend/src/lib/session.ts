import { sign, verify } from "hono/jwt";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import type { Context } from "hono";
import { config } from "../config.js";

export interface SessionPayload {
  /** Local user id (`users.id`), not the OIDC subject. */
  sub: string;
  username: string;
}

/** Transient state kept between the login redirect and the callback. */
export interface PendingLogin {
  state: string;
  nonce: string;
  codeVerifier: string;
  returnTo: string;
}

const PENDING_COOKIE = "yutooob_oidc";
const PENDING_TTL_SECONDS = 600;

const DURATION_UNITS: Record<string, number> = { s: 1, m: 60, h: 3600, d: 86_400 };

/** Parse a duration such as `15m` or `7d` into seconds. */
export function parseDuration(value: string): number {
  const match = /^(\d+)([smhd])$/.exec(value.trim());
  if (!match) {
    throw new Error(`Invalid duration "${value}" (expected e.g. "7d")`);
  }
  return Number(match[1]) * DURATION_UNITS[match[2]];
}

function nowSeconds(): number {
  return Math.floor(Date.now() / 1000);
}

const cookieOptions = {
  httpOnly: true,
  sameSite: "Lax" as const,
  path: config.basePath,
  secure: config.session.secure,
};

export async function createSession(user: { id: number; username: string }): Promise<string> {
  const iat = nowSeconds();
  return sign(
    {
      sub: String(user.id),
      username: user.username,
      iat,
      exp: iat + parseDuration(config.session.ttl),
    },
    config.session.secret,
    "HS256",
  );
}

export async function readSession(c: Context): Promise<SessionPayload | null> {
  const token = getCookie(c, config.session.cookieName);
  if (!token) return null;

  try {
    const payload = await verify(token, config.session.secret, "HS256");
    if (typeof payload.sub !== "string" || typeof payload.username !== "string") {
      return null;
    }
    return { sub: payload.sub, username: payload.username };
  } catch {
    return null;
  }
}

export function setSessionCookie(c: Context, token: string): void {
  setCookie(c, config.session.cookieName, token, {
    ...cookieOptions,
    maxAge: parseDuration(config.session.ttl),
  });
}

export function clearSessionCookie(c: Context): void {
  deleteCookie(c, config.session.cookieName, { path: config.basePath });
}

export async function setPendingLogin(c: Context, pending: PendingLogin): Promise<void> {
  const token = await sign(
    { ...pending, exp: nowSeconds() + PENDING_TTL_SECONDS },
    config.session.secret,
    "HS256",
  );
  setCookie(c, PENDING_COOKIE, token, {
    ...cookieOptions,
    maxAge: PENDING_TTL_SECONDS,
  });
}

/** Read and immediately discard the pending-login cookie (single use). */
export async function takePendingLogin(c: Context): Promise<PendingLogin | null> {
  const token = getCookie(c, PENDING_COOKIE);
  deleteCookie(c, PENDING_COOKIE, { path: config.basePath });
  if (!token) return null;

  try {
    const payload = await verify(token, config.session.secret, "HS256");
    if (
      typeof payload.state !== "string" ||
      typeof payload.nonce !== "string" ||
      typeof payload.codeVerifier !== "string"
    ) {
      return null;
    }
    return {
      state: payload.state,
      nonce: payload.nonce,
      codeVerifier: payload.codeVerifier,
      returnTo: typeof payload.returnTo === "string" ? payload.returnTo : config.basePath,
    };
  } catch {
    return null;
  }
}
