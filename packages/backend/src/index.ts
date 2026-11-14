import { Hono } from "hono";
import { cors } from "hono/cors";
import { serve } from "@hono/node-server";
import { config } from "./config.js";
import { auth } from "./routes/auth.js";
import { youtube } from "./routes/youtube.js";
import { proxy } from "./routes/proxy.js";
import { subscriptions } from "./routes/subscriptions.js";
import { getInnertube } from "./services/youtube.js";
import { logger } from "./lib/logger.js";

const app = new Hono();

// Global CORS for API routes
app.use(
  "/api/*",
  cors({
    origin: config.corsOrigin,
    allowMethods: ["GET", "POST", "PUT", "DELETE", "OPTIONS"],
    allowHeaders: ["*"],
  }),
);

// Mount auth (Authelia OIDC relying party)
app.route("/api/auth", auth);

// Mount YouTube data routes
app.route("/api/youtube", youtube);

// Mount subscription routes (session cookie required)
app.route("/api/subscriptions", subscriptions);

// Same-origin CORS proxy for YouTube CDNs (googlevideo, ytimg, youtubei)
app.route("/api/proxy", proxy);

// Health check
app.get("/api/health", (c) => c.json({ status: "ok" }));

// Start server
logger.info({ port: config.port, oidcIssuer: config.oidc.issuer }, "starting backend");

if (!config.oidc.clientSecret) {
  logger.warn("OIDC_CLIENT_SECRET is not set; sign-in will fail until the client is configured");
}

// Pre-warm the YouTube.js session
getInnertube().then(
  () => logger.info("YouTube.js session ready"),
  (err) => logger.error({ err }, "YouTube.js session init failed"),
);

serve({ fetch: app.fetch, port: config.port }, (info) => {
  logger.info({ port: info.port }, "listening");
});
