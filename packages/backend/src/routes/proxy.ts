import { type IncomingHttpHeaders } from "node:http";
import { Agent, request as httpsRequest } from "node:https";
import { Readable } from "node:stream";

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
 * Header handling follows kira's companion proxy
 * (https://github.com/LuanRT/kira — MIT, Copyright (c) 2025 LuanRT; see
 * NOTICE.md): YouTube.js serialises the headers it wants into `__headers` (the
 * browser cannot send some of them), we replay those, then overlay the headers
 * the browser *did* send (Range, User-Agent, Authorization).
 *
 * Request bodies are buffered rather than streamed. Chromium only supports
 * streamed request uploads over HTTP/2, so forwarding a ReadableStream here
 * makes it fail with net::ERR_ALPN_NEGOTIATION_FAILED.
 *
 * The upstream is a plain `https.request` rather than `fetch`. YouTube sends
 * roughly 17 KiB of response headers for a browser user agent — report-only
 * CSP and connection-allowlist policies — and undici caps those at 16 KiB,
 * which it reports as `UND_ERR_HEADERS_OVERFLOW`. `fetch` surfaces that as a
 * thrown request, so the proxy answered 502 and player creation failed with
 * "Failed to get player id". The `http` module takes the limit per request.
 */

const proxy = new Hono();

const PREFIX = "/api/proxy";

/**
 * Node's http parser and undici both default to 16 KiB of response headers.
 * YouTube exceeds that for browser user agents, so give the upstream room; the
 * bound is still finite so a hostile host cannot exhaust memory.
 */
const MAX_UPSTREAM_HEADER_BYTES = 64 * 1024;

const MAX_REDIRECTS = 5;
const REDIRECT_CODES = new Set([301, 302, 303, 307, 308]);

/** Small pool; the proxy talks to the same handful of hosts on every request. */
const upstreamAgent = new Agent({ keepAlive: true });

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

  let body: Buffer | undefined;
  if (c.req.method !== "GET" && c.req.method !== "HEAD") {
    body = Buffer.from(await c.req.arrayBuffer());
  }

  try {
    const upstream = await requestUpstream(
      upstreamUrl,
      c.req.method,
      Object.fromEntries(headers),
      body,
    );

    const responseHeaders = new Headers();
    for (const name of PASS_RESPONSE_HEADERS) {
      const value = upstream.headers[name];
      if (typeof value === "string") responseHeaders.set(name, value);
    }

    return new Response(Readable.toWeb(upstream.stream) as ReadableStream, {
      status: upstream.status,
      headers: responseHeaders,
    });
  } catch (err) {
    logger.error({ err, url: upstreamUrl.toString() }, "proxy request failed");
    return c.text("Proxy request failed", 502);
  }
});

interface UpstreamResponse {
  status: number;
  headers: IncomingHttpHeaders;
  stream: Readable;
}

/**
 * Send one upstream request, following redirects the way `fetch` would.
 *
 * The response body is handed back unread so the caller can stream it out
 * without buffering a video segment in memory.
 */
function requestUpstream(
  url: URL,
  method: string,
  headers: Record<string, string>,
  body: Buffer | undefined,
  redirects = 0,
): Promise<UpstreamResponse> {
  return new Promise((resolve, reject) => {
    const outgoing = { ...headers };
    if (body === undefined) delete outgoing["content-length"];
    else outgoing["content-length"] = String(body.length);

    const req = httpsRequest(
      url,
      { method, headers: outgoing, agent: upstreamAgent, maxHeaderSize: MAX_UPSTREAM_HEADER_BYTES },
      (res) => {
        const status = res.statusCode ?? 502;
        const location = res.headers.location;

        if (REDIRECT_CODES.has(status) && location && redirects < MAX_REDIRECTS) {
          res.resume();
          // 303 always drops the body; 301 and 302 do the same for POST, which
          // only the InnerTube calls use.
          const toGet =
            status === 303 ||
            ((status === 301 || status === 302) && method !== "GET" && method !== "HEAD");
          resolve(
            requestUpstream(
              new URL(location, url),
              toGet ? "GET" : method,
              outgoing,
              toGet ? undefined : body,
              redirects + 1,
            ),
          );
          return;
        }

        resolve({ status, headers: res.headers, stream: res });
      },
    );

    req.on("error", reject);

    if (body) req.write(body);
    req.end();
  });
}

export { proxy };
