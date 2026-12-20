import { Innertube, UniversalCache, Platform, Types } from "youtubei.js/web";
import { apiBase } from "@/lib/basePath";

let innertubePromise: Promise<Innertube> | null = null;

// youtubei.js/web ships no JS evaluator. The player script it passes in already
// ends with `return process(...)`, so it only needs to be run.
Platform.shim.eval = async (data: Types.BuildScriptResult) => new Function(data.output)();

/** Same-origin proxy exposed by the backend; Vite forwards /api in dev. */
const PROXY_PATH = `${apiBase}/proxy`;

/**
 * Buffer any request body before handing it to the proxy.
 *
 * Chromium only supports streamed request uploads over HTTP/2, and the proxy
 * speaks HTTP/1.1, so forwarding a ReadableStream fails with
 * `net::ERR_ALPN_NEGOTIATION_FAILED`. The bodies here are small JSON payloads.
 */
async function bufferBody(body: BodyInit | null | undefined): Promise<BodyInit | undefined> {
  if (body === null || body === undefined) return undefined;
  if (
    typeof body === "string" ||
    body instanceof Blob ||
    body instanceof FormData ||
    body instanceof URLSearchParams ||
    body instanceof ArrayBuffer
  ) {
    return body;
  }
  if (ArrayBuffer.isView(body)) return body as BodyInit;
  return await new Response(body as ReadableStream).arrayBuffer();
}

/**
 * Creates a fetch function that routes YouTube/Google requests through the
 * backend's same-origin CORS proxy. Headers are serialized into the __headers
 * query param so the browser doesn't drop them (same approach as kira).
 */
function createProxyFetch(): typeof fetch {
  return async (input, init) => {
    let originalUrl: string;
    let originalMethod: string;
    let rawBody: BodyInit | null | undefined;

    if (input instanceof Request) {
      originalUrl = input.url;
      originalMethod = init?.method ?? input.method;
      // YouTube.js's HTTPClient injects the client context and auth headers
      // into the payload, then passes the final values through `init` while
      // `input` still holds the pre-adjustment body/headers. Prefer `init`.
      rawBody = init?.body ?? input.body;
    } else {
      originalUrl = typeof input === "string" ? input : input.href;
      originalMethod = init?.method ?? "GET";
      rawBody = init?.body;
    }

    const url = new URL(originalUrl);
    const host = url.host;

    // Collect headers that YouTube.js set on the request and encode them
    // into the URL so they survive the browser's forbidden-header rules.
    const headers = new Headers(
      init?.headers ?? (input instanceof Request ? input.headers : undefined),
    );
    const headerPairs: [string, string][] = [];
    headers.forEach((value, key) => {
      headerPairs.push([key, value]);
    });

    // Build the proxy URL: encode original headers as __headers,
    // and the target host as __host.
    url.searchParams.set("__headers", JSON.stringify(headerPairs));
    url.searchParams.set("__host", host);

    const proxyUrl = `${PROXY_PATH}${url.pathname}${url.search}`;
    const body = await bufferBody(rawBody);

    console.log("[ProxyFetch]", originalMethod, proxyUrl.substring(0, 120));
    const res = await fetch(proxyUrl, {
      method: originalMethod,
      body,
    });
    console.log("[ProxyFetch] response:", res.status, res.statusText);
    return res;
  };
}

class PlayerCache extends UniversalCache {
  override async get(key: string): Promise<ArrayBuffer | undefined> {
    const local = await super.get(key);
    if (local || !/^[a-f0-9]{8}$/i.test(key)) return local;

    // YouTube.js checks the library version and falls back to base.js on a miss.
    try {
      const response = await fetch(`${apiBase}/youtube/player/${key}`, {
        signal: AbortSignal.timeout(1500),
      });
      if (response.status !== 200) return undefined;
      const data = await response.arrayBuffer();
      await super.set(key, data);
      return data;
    } catch {
      return undefined;
    }
  }
}

export async function getInnertube(): Promise<Innertube> {
  if (!innertubePromise) {
    console.log("[Innertube] Creating session...");
    innertubePromise = Innertube.create({
      cache: new PlayerCache(false),
      fetch: createProxyFetch(),
      generate_session_locally: true,
      enable_session_cache: true,
    })
      .then((it) => {
        console.log("[Innertube] Session created successfully");
        return it;
      })
      .catch((err) => {
        console.error("[Innertube] Session creation failed:", err);
        innertubePromise = null; // allow retry
        throw err;
      });
  }
  return innertubePromise;
}

/**
 * Drop the cached session so the next getInnertube() gets a fresh visitor id.
 * A playback session held by YouTube at startup can be tied to the visitor.
 */
export function resetInnertube(): void {
  innertubePromise = null;
}
