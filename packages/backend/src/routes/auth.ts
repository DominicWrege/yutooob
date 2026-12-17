import { Hono } from "hono";
import { config } from "../config.js";
import { HttpError } from "../lib/errors.js";
import { logger } from "../lib/logger.js";
import {
  authorizationUrl,
  exchangeCallback,
  newNonce,
  newPkceVerifier,
  newState,
} from "../lib/oidc.js";
import {
  clearSessionCookie,
  createSession,
  setPendingLogin,
  setSessionCookie,
  takePendingLogin,
} from "../lib/session.js";
import { requireAuth, type AppEnv } from "../middleware/auth.js";
import { findUserById, toPublicUser, upsertUser } from "../services/users.js";

const auth = new Hono<AppEnv>();

auth.onError((err, c) => {
  if (err instanceof HttpError) {
    return c.json({ error: err.code, message: err.message }, err.status);
  }
  logger.error({ err }, "auth request failed");
  // pino's transport is async, so also print synchronously for test output.
  console.error("[auth] unhandled error:", err);
  return c.json({ error: "Internal Server Error", message: "Something went wrong" }, 500);
});

/** Only allow return paths inside this app (no open redirects). */
function safeReturnTo(value: string | undefined): string {
  if (!value || !value.startsWith(config.basePath) || value.startsWith("//")) {
    return config.basePath;
  }
  return value;
}

// GET /api/auth/login — start the OIDC authorization code flow.
auth.get("/login", async (c) => {
  if (config.local) return c.redirect(config.basePath, 302);

  const pending = {
    state: newState(),
    nonce: newNonce(),
    codeVerifier: newPkceVerifier(),
    returnTo: safeReturnTo(c.req.query("returnTo")),
  };

  const url = await authorizationUrl(pending);
  await setPendingLogin(c, pending);
  return c.redirect(url.toString(), 302);
});

// GET /api/auth/callback — verify state, exchange the code, start a session.
auth.get("/callback", async (c) => {
  if (config.local) return c.redirect(config.basePath, 302);

  const pending = await takePendingLogin(c);
  if (!pending) {
    throw new HttpError(
      400,
      "Invalid login state",
      "Login session missing or expired; start sign-in again.",
    );
  }

  // Rebuild the URL as the browser saw it. Behind the Vite/reverse proxy the
  // backend's own origin differs from the registered redirect URI, and
  // openid-client derives `redirect_uri` from this value.
  const callbackUrl = new URL(config.oidc.redirectUri);
  callbackUrl.search = new URL(c.req.url).search;

  const providerError = callbackUrl.searchParams.get("error");
  if (providerError) {
    const description = callbackUrl.searchParams.get("error_description") ?? "Sign-in was rejected";
    throw new HttpError(401, providerError, description);
  }

  if (callbackUrl.searchParams.get("state") !== pending.state) {
    throw new HttpError(400, "Invalid login state", "State mismatch; start sign-in again.");
  }

  if (!config.oidc.clientSecret) {
    throw new HttpError(500, "OIDC not configured", "OIDC_CLIENT_SECRET is not set on the server.");
  }

  let identity;
  try {
    identity = await exchangeCallback(callbackUrl, pending);
  } catch (err) {
    logger.error({ err }, "oidc code exchange failed");
    throw new HttpError(
      401,
      "Login failed",
      "Could not complete sign-in with the identity provider.",
    );
  }

  const user = await upsertUser(identity);
  setSessionCookie(c, await createSession({ id: user.id, username: user.username }));

  return c.redirect(pending.returnTo, 302);
});

// GET /api/auth/me — the SPA's view of the current session.
auth.get("/me", requireAuth, async (c) => {
  const user = await findUserById(c.get("userId"));
  if (!user) {
    clearSessionCookie(c);
    throw new HttpError(401, "Unauthorized", "Session user no longer exists");
  }
  return c.json({ user: toPublicUser(user), local: config.local });
});

// POST /api/auth/logout — clear the local session. Authelia advertises no
// end_session_endpoint, so the IdP session is left intact.
auth.post("/logout", (c) => {
  clearSessionCookie(c);
  return c.body(null, 204);
});

export { auth };
