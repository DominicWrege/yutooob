import { Hono } from "hono";
import { cors } from "hono/cors";
import { logger } from "../lib/logger.js";

const proxy = new Hono();

// CORS preflight for all proxy routes
proxy.use(
  "*",
  cors({
    origin: "*",
    allowMethods: ["GET", "POST", "PUT", "DELETE", "OPTIONS", "HEAD"],
    allowHeaders: ["*"],
  }),
);

proxy.all("*", async (c) => {
  const host = c.req.query("__host");
  if (!host) {
    return c.json({ error: "Missing __host query parameter" }, 400);
  }

  // Reconstruct the real URL
  const proxyPath = c.req.path.replace(/^\/api\/proxy/, "");
  const targetUrl = new URL(c.req.url);
  const searchParams = new URLSearchParams(targetUrl.search);
  searchParams.delete("__host");
  const qs = searchParams.toString();
  const realUrl = `https://${host}${proxyPath}${qs ? "?" + qs : ""}`;

  logger.debug({ method: c.req.method, url: realUrl }, "proxy request");

  // Build upstream headers
  const upstreamHeaders = new Headers();
  c.req.raw.headers.forEach((value, key) => {
    const lower = key.toLowerCase();
    // Strip hop-by-hop and browser-specific headers
    if (
      lower === "host" ||
      lower === "origin" ||
      lower === "referer" ||
      lower === "connection" ||
      lower === "sec-fetch-site" ||
      lower === "sec-fetch-mode" ||
      lower === "sec-fetch-dest"
    ) {
      return;
    }
    upstreamHeaders.set(key, value);
  });
  upstreamHeaders.set("Origin", `https://${host}`);
  upstreamHeaders.set("Referer", `https://${host}/`);

  // Build request
  const fetchInit: RequestInit = {
    method: c.req.method,
    headers: upstreamHeaders,
    redirect: "follow",
  };

  // Forward body for non-GET/HEAD requests
  if (c.req.method !== "GET" && c.req.method !== "HEAD") {
    const contentType = c.req.header("Content-Type") || "";
    if (
      contentType.startsWith("application/json") ||
      contentType.startsWith("application/x-www-form-urlencoded")
    ) {
      fetchInit.body = await c.req.text();
    } else {
      fetchInit.body = await c.req.arrayBuffer();
    }
  }

  try {
    const response = await fetch(realUrl, fetchInit);

    // Build response headers with CORS
    const resHeaders = new Headers(response.headers);
    resHeaders.set("Access-Control-Allow-Origin", "*");
    resHeaders.set("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS, HEAD");
    resHeaders.set("Access-Control-Allow-Headers", "*");
    resHeaders.delete("content-encoding"); // Let Hono handle encoding

    return new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers: resHeaders,
    });
  } catch (err) {
    logger.error({ err }, "proxy request failed");
    return c.json({ error: "Proxy request failed" }, 502);
  }
});

export { proxy };
