/**
 * Path prefix the app is served under, such as `/youtube/` when a reverse proxy
 * publishes it at `https://example.com/youtube/`. Always starts and ends with
 * "/"; the root is "/".
 *
 * Segments are limited to URL-safe characters so the value can go into
 * `index.html`, nginx locations and cookie paths without escaping.
 */
export function normalizeBasePath(raw: string | undefined): string {
  const value = raw?.trim() ?? "";
  if (value === "" || value === "/") return "/";

  const segments = value.split("/").filter((segment) => segment !== "");
  const valid = segments.every(
    (segment) => /^[A-Za-z0-9._~-]+$/.test(segment) && segment !== "." && segment !== "..",
  );
  if (!valid || value.includes("//")) {
    throw new Error(
      `BASE_PATH "${value}" is not a path such as /youtube/ (letters, digits, . _ ~ - only)`,
    );
  }
  return `/${segments.join("/")}/`;
}

/**
 * Point the SPA's `<base href="/">` and its root-relative `og:image` at the
 * configured prefix; link preview scrapers ignore `<base href>`.
 */
export function injectBaseHref(html: string, basePath: string): string {
  return html
    .replace('<base href="/"', `<base href="${basePath}"`)
    .replace('content="/og-image.png"', `content="${basePath}og-image.png"`);
}
