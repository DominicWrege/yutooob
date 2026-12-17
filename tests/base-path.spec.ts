import { expect, test } from "@playwright/test";

import { injectBaseHref, normalizeBasePath } from "../packages/backend/src/lib/basePath";

test.describe("BASE_PATH", () => {
  test("defaults to the root", () => {
    expect(normalizeBasePath(undefined)).toBe("/");
    expect(normalizeBasePath("")).toBe("/");
    expect(normalizeBasePath(" / ")).toBe("/");
  });

  test("adds the leading and trailing slash", () => {
    expect(normalizeBasePath("youtube")).toBe("/youtube/");
    expect(normalizeBasePath("/youtube")).toBe("/youtube/");
    expect(normalizeBasePath("/apps/youtube/")).toBe("/apps/youtube/");
  });

  test("rejects values that are not a plain path", () => {
    for (const value of ["/a//b/", "/../", "/./x/", "/you tube/", '/x"/', "https://host/x/"]) {
      expect(() => normalizeBasePath(value), value).toThrow(/BASE_PATH/);
    }
  });

  test("rewrites only the placeholder base href", () => {
    const html = '<head><base href="/" /><link href="favicon.svg"></head>';
    expect(injectBaseHref(html, "/youtube/")).toBe(
      '<head><base href="/youtube/" /><link href="favicon.svg"></head>',
    );
  });

  test("prefixes the og:image", () => {
    const html = '<meta property="og:image" content="/og-image.png" />';
    expect(injectBaseHref(html, "/youtube/")).toBe(
      '<meta property="og:image" content="/youtube/og-image.png" />',
    );
  });
});
