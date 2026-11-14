import { Hono } from "hono";
import { logger } from "../lib/logger.js";

/**
 * Same-origin CORS proxy for YouTube CDNs.
 *
 * The browser cannot fetch `googlevideo.com` segments or some InnerTube
 * endpoints directly because they don't send CORS headers. Requests arrive
 * here as `/api/proxy/<path>?__host=<target host>` so the browser sees a
 * same-origin URL; we rebuild the upstream request and stream it back.
 *
 * Header handling mirrors kira's companion proxy: YouTube.js serialises the
 * headers it wants into `__headers` (the browser cannot send some of them),
 * we replay those, then overlay the headers the browser *did* send (Range,
 * User-Agent, Authorization).
 *
 * Request bodies are buffered rather than streamed. Chromium only supports
 * streamed request uploads over HTTP/2, so forwarding a ReadableStream here
 * makes it fail with net::ERR_ALPN_NEGOTIATION_FAILED.
 */

const proxy = new Hono();

const PREFIX = "/api/proxy";

/** Query params that control the proxy itself, not the upstream request. */
const CONTROL_PARAMS = new Set(["__host", "__headers"]);

/** Browser/hop-by-hop headers that must not be forwarded upstream. */
const STRIP_REQUEST_HEADERS = new Set([
  "host",
  "connection",
  "keep-alive",
  "proxy-authenticate",
  "proxy-authorization",
  "te",
  "trailer",
  "transfer-encoding",
  "upgrade",
  "origin",
  "referer",
  "content-length",
  "accept-encoding",
  "sec-fetch-site",
  "sec-fetch-mode",
  "sec-fetch-dest",
  "sec-fetch-user",
]);

/**
 * Only a small whitelist of response headers is forwarded. `content-length`
 * and `content-encoding` are deliberately omitted: fetch() transparently
 * decompresses the upstream body, so the upstream values would be wrong.
 */
const PASS_RESPONSE_HEADERS = [
  "content-type",
  "content-disposition",
  "accept-ranges",
  "content-range",
];

proxy.all("*", async (c) => {
  const requestUrl = new URL(c.req.url);
  const host = requestUrl.searchParams.get("__host");

  if (!host) {
    return c.text(
      "Request is formatted incorrectly. Please include __host in the query string.",
      400,
    );
  }

  const path = requestUrl.pathname.slice(PREFIX.length) || "/";
  const upstreamUrl = new URL(`https://${host}${path}`);

  requestUrl.searchParams.forEach((value, key) => {
    if (!CONTROL_PARAMS.has(key)) upstreamUrl.searchParams.set(key, value);
  });

  // Replay the headers YouTube.js serialised into __headers first, then
  // overlay the real request headers on top.
  const headers = new Headers();

  const encodedHeaders = requestUrl.searchParams.get("__headers");
  if (encodedHeaders) {
    try {
      const pairs = JSON.parse(encodedHeaders) as [string, string][];
      for (const [key, value] of pairs) headers.set(key, value);
    } catch {
      logger.warn("proxy: ignoring malformed __headers");
    }
  }

  c.req.raw.headers.forEach((value, key) => {
    if (STRIP_REQUEST_HEADERS.has(key.toLowerCase())) return;
    headers.set(key, value);
  });

  if (host.includes("youtube")) {
    headers.set("origin", "https://www.youtube.com");
    headers.set("referer", "https://www.youtube.com/");
  }

  let body: ArrayBuffer | undefined;
  if (c.req.method !== "GET" && c.req.method !== "HEAD") {
    body = await c.req.arrayBuffer();
  }

  try {
    const upstream = await fetch(upstreamUrl, {
      method: c.req.method,
      headers,
      body,
      redirect: "follow",
    });

    const responseHeaders = new Headers();
    for (const name of PASS_RESPONSE_HEADERS) {
      const value = upstream.headers.get(name);
      if (value) responseHeaders.set(name, value);
    }

    return new Response(upstream.body, {
      status: upstream.status,
      headers: responseHeaders,
    });
  } catch (err) {
    logger.error({ err, url: upstreamUrl.toString() }, "proxy request failed");
    return c.text("Proxy request failed", 502);
  }
});

export { proxy };
