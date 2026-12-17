import "dotenv/config";
import { resolve } from "node:path";
import { normalizeBasePath } from "./lib/basePath.js";
import { resolveLandingUrl } from "./lib/landingUrl.js";

const redirectUri = process.env.OIDC_REDIRECT_URI || "http://localhost:5173/api/auth/callback";

/** Positive integer from the environment, or the fallback when unset/invalid. */
function positiveInt(raw: string | undefined, fallback: number): number {
  const parsed = Number.parseInt(raw ?? "", 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

export const config = {
  port: parseInt(process.env.PORT || "3001", 10),
  /**
   * Interface to bind. A reverse proxy on the same host only needs loopback;
   * 0.0.0.0 is the container-friendly default, where nothing else can reach
   * the port.
   */
  host: process.env.HOST || "0.0.0.0",
  corsOrigin: process.env.CORS_ORIGIN || "http://localhost:5173",
  /** Path prefix the app is served under; "/" unless hosted below a path. */
  basePath: normalizeBasePath(process.env.BASE_PATH),
  databasePath: process.env.DATABASE_PATH || "./data/yutooob.db",

  /** Single-user desktop mode: no OIDC, one local account. */
  local: process.env.YUTOOOB_LOCAL === "true",

  /** Built SPA to serve when running as the desktop app's embedded server. */
  frontendDir: process.env.FRONTEND_DIR ? resolve(process.env.FRONTEND_DIR) : null,

  /** Authelia is the identity provider; Yutooob never stores passwords. */
  oidc: {
    issuer: process.env.OIDC_ISSUER || "https://auth.home.5kw.li",
    clientId: process.env.OIDC_CLIENT_ID || "yutooob",
    clientSecret: process.env.OIDC_CLIENT_SECRET || "",
    redirectUri,
    scope: process.env.OIDC_SCOPE || "openid profile email groups",
  },

  /** Apply committed SQL migrations on start (containers use an empty volume). */
  runMigrations: process.env.RUN_MIGRATIONS === "true",

  /** Trust X-Forwarded-For; only enable behind a proxy that sets it. */
  trustProxy: process.env.TRUST_PROXY === "true",

  /**
   * In-app path a signed-out visitor is sent to when they open "/". Set with
   * `LANDING_URL`; invalid values fall back to the default overview.
   */
  landingUrl: resolveLandingUrl(process.env.LANDING_URL),

  rateLimit: {
    windowMs: parseInt(process.env.RATE_LIMIT_WINDOW_MS || "60000", 10),
    max: parseInt(process.env.RATE_LIMIT_MAX || "600", 10),
  },

  /**
   * SponsorBlock segments are fetched by the server, so every viewer, device
   * and restart shares one cache. `staleHours` is an absolute age from the last
   * confirmation, not an extra window on top of the TTL.
   */
  sponsorBlock: {
    enabled: process.env.SPONSORBLOCK_ENABLED !== "false",
    apiUrl: (process.env.SPONSORBLOCK_API_URL || "https://sponsor.ajay.app").replace(/\/+$/, ""),
    ttlHours: positiveInt(process.env.SPONSORBLOCK_TTL_HOURS, 24),
    staleHours: positiveInt(process.env.SPONSORBLOCK_STALE_HOURS, 168),
  },

  session: {
    secret: process.env.SESSION_SECRET || process.env.JWT_SECRET || "dev-secret-change-me",
    ttl: process.env.SESSION_TTL || "7d",
    cookieName: "yutooob_session",
    // Secure cookies are required over https; keep them off for http://localhost.
    secure: redirectUri.startsWith("https://"),
  },
} as const;
