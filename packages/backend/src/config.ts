import "dotenv/config";

const redirectUri = process.env.OIDC_REDIRECT_URI || "http://localhost:5173/api/auth/callback";

export const config = {
  port: parseInt(process.env.PORT || "3001", 10),
  corsOrigin: process.env.CORS_ORIGIN || "http://localhost:5173",
  databasePath: process.env.DATABASE_PATH || "./data/yutooob.db",

  /** Authelia is the identity provider; Yutooob never stores passwords. */
  oidc: {
    issuer: process.env.OIDC_ISSUER || "https://auth.home.5kw.li",
    clientId: process.env.OIDC_CLIENT_ID || "yutooob",
    clientSecret: process.env.OIDC_CLIENT_SECRET || "",
    redirectUri,
    scope: process.env.OIDC_SCOPE || "openid profile email groups",
  },

  session: {
    secret: process.env.SESSION_SECRET || process.env.JWT_SECRET || "dev-secret-change-me",
    ttl: process.env.SESSION_TTL || "7d",
    cookieName: "yutooob_session",
    // Secure cookies are required over https; keep them off for http://localhost.
    secure: redirectUri.startsWith("https://"),
  },
} as const;
