import { Innertube, UniversalCache } from "youtubei.js/web";

let innertubePromise: Promise<Innertube> | null = null;

/**
 * Creates a fetch function that routes YouTube/Google requests through the
 * backend CORS proxy using the __host query parameter pattern.
 */
function createProxyFetch(): typeof fetch {
  return async (input, init) => {
    // Extract the original URL and init from either form
    let originalUrl: string;
    let originalInit: RequestInit | undefined;

    if (input instanceof Request) {
      originalUrl = input.url;
      originalInit = {
        method: input.method,
        headers: input.headers,
        body: input.body,
        // Include other relevant properties
        ...(input.signal ? { signal: input.signal } : {}),
      };
    } else {
      originalUrl = typeof input === "string" ? input : input.href;
      originalInit = init;
    }

    const url = new URL(originalUrl);
    const host = url.host;

    // Build proxy URL: /api/proxy/<path>?<params>&__host=<host>
    const qs = url.search
      ? `${url.search}&__host=${host}`
      : `?__host=${host}`;
    const proxyUrl = `/api/proxy${url.pathname}${qs}`;

    return fetch(proxyUrl, originalInit);
  };
}

export async function getInnertube(): Promise<Innertube> {
  if (!innertubePromise) {
    innertubePromise = Innertube.create({
      cache: new UniversalCache(false), // in-memory only
      fetch: createProxyFetch(),
      generate_session_locally: true,
      enable_session_cache: true,
    });
  }
  return innertubePromise;
}

/** Reset the singleton (e.g. if the session expires). */
export function resetInnertube(): void {
  innertubePromise = null;
}
