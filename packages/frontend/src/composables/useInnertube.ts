import { Innertube, UniversalCache, Platform, Types } from "youtubei.js/web";

let innertubePromise: Promise<Innertube> | null = null;

// Override eval to handle the player JavaScript (same as kira).
// Without this, the player source evaluation throws "Unterminated string literal".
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

/**
 * Creates a fetch function that routes YouTube/Google requests through the
 * backend CORS proxy. Headers are serialized into the __headers query param
 * so the browser doesn't block them (same approach as kira).
 */
function createProxyFetch(): typeof fetch {
  // Standalone proxy runs on its own port — no /api/proxy path prefix.
  // In dev, call it directly. In prod, set VITE_PROXY_BASE to the proxy origin.
  const proxyBase = import.meta.env.DEV
    ? "http://localhost:8080"
    : (import.meta.env.VITE_PROXY_BASE || "");

  return async (input, init) => {
    let originalUrl: string;
    let originalMethod: string;
    let originalBody: BodyInit | null | undefined;

    if (input instanceof Request) {
      originalUrl = input.url;
      originalMethod = input.method;
      originalBody = input.body;
    } else {
      originalUrl = typeof input === "string" ? input : input.href;
      originalMethod = init?.method ?? "GET";
      originalBody = init?.body;
    }

    const url = new URL(originalUrl);
    const host = url.host;

    // Collect headers that YouTube.js set on the request and encode them
    // into the URL so they bypass CORS restrictions (same approach as kira).
    const headers = new Headers(
      input instanceof Request ? input.headers : init?.headers,
    );
    const headerPairs: [string, string][] = [];
    headers.forEach((value, key) => {
      headerPairs.push([key, value]);
    });

    // Build the proxy URL: encode original headers as __headers,
    // and the target host as __host.
    url.searchParams.set("__headers", JSON.stringify(headerPairs));
    url.searchParams.set("__host", host);
    url.search = url.search; // force re-serialization

    const proxyUrl = `${proxyBase}${url.pathname}${url.search}`;

    console.log("[ProxyFetch]", originalMethod, proxyUrl.substring(0, 120));
    const res = await fetch(proxyUrl, {
      method: originalMethod,
      body: originalBody ?? undefined,
      ...(originalBody ? { duplex: "half" } : {}),
    } as RequestInit);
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
    }).then((it) => {
      console.log("[Innertube] Session created successfully");
      return it;
    }).catch((err) => {
      console.error("[Innertube] Session creation failed:", err);
      innertubePromise = null; // allow retry
      throw err;
    });
  }
  return innertubePromise;
}

/** Reset the singleton (e.g. if the session expires). */
export function resetInnertube(): void {
  innertubePromise = null;
}
