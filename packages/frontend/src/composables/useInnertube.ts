import { Innertube, UniversalCache, Platform, Types } from "youtubei.js/web";
import { apiBase } from "@/lib/basePath";

let innertubePromise: Promise<Innertube> | null = null;

// Override eval to handle the player JavaScript, as kira does
// (https://github.com/LuanRT/kira — MIT, Copyright (c) 2025 LuanRT; see
// docs/NOTICE.md). Without this, the player source evaluation throws
// "Unterminated string literal".
Platform.shim.eval = async (
  data: Types.BuildScriptResult,
  env: Record<string, Types.VMPrimative>,
) => {
  const properties: string[] = [];
  if (env.n) properties.push(`n: exportedVars.nFunction("${env.n}")`);
  if (env.sig) properties.push(`sig: exportedVars.sigFunction("${env.sig}")`);
  const code = `${data.output}\nreturn { ${properties.join(", ")} }`;
  return new Function(code)();
};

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

export async function getInnertube(): Promise<Innertube> {
  if (!innertubePromise) {
    console.log("[Innertube] Creating session...");
    innertubePromise = Innertube.create({
      cache: new UniversalCache(false),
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
