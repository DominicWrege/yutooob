import { Hono } from "hono";
import { cors } from "hono/cors";
import { serve } from "@hono/node-server";
import { config } from "./config.js";
import { proxy } from "./routes/proxy.js";
import { youtube } from "./routes/youtube.js";
import { getInnertube } from "./services/youtube.js";
import { logger } from "./lib/logger.js";

const app = new Hono();

// Global CORS for API routes
app.use(
  "/api/*",
  cors({
    origin: config.corsOrigin,
    allowMethods: ["GET", "POST", "PUT", "DELETE", "OPTIONS"],
    allowHeaders: ["Content-Type", "Authorization"],
  }),
);

// Mount proxy routes
app.route("/api/proxy", proxy);

// Mount YouTube data routes
app.route("/api/youtube", youtube);

// Health check
app.get("/api/health", (c) => c.json({ status: "ok" }));

// Start server
logger.info({ port: config.port }, "starting backend");

// Pre-warm the YouTube.js session
getInnertube().then(
  () => logger.info("YouTube.js session ready"),
  (err) => logger.error({ err }, "YouTube.js session init failed"),
);

serve({ fetch: app.fetch, port: config.port }, (info) => {
  logger.info({ port: info.port }, "listening");
});
