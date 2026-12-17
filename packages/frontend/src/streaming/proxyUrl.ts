import { apiBase } from "@/lib/basePath";
import { checkExtension } from "@/utils/helpers";

/** Same-origin proxy exposed by the backend; Vite forwards /api in dev. */
const PROXY_PATH = `${apiBase}/proxy`;

/**
 * Route a googlevideo URL through the backend proxy.
 *
 * The browser cannot fetch `googlevideo.com` directly: the CDN does not send
 * CORS headers. Every segment request is rewritten to `/api/proxy/<path>` with
 * the original host in `__host`. The browser extension, when installed, does
 * the proxying itself and needs the original URL untouched.
 */
export function proxySegmentUrl(url: string): string {
  if (checkExtension() || url.startsWith("/")) return url;

  const parsed = new URL(url);
  if (!parsed.host.endsWith(".googlevideo.com") && !parsed.href.includes("drm")) return url;

  const proxied = new URL(parsed.toString());
  proxied.searchParams.set("__host", parsed.host);
  proxied.pathname = `${PROXY_PATH}${parsed.pathname}`;
  proxied.protocol = window.location.protocol;
  proxied.host = window.location.host;
  return proxied.toString();
}
