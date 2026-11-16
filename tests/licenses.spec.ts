import path from "node:path";

import { test, expect } from "@playwright/test";

import {
  collectPackageLicenses,
  packageDirectoryOf,
  renderLicensesFile,
} from "../packages/frontend/build/thirdPartyLicenses";

/**
 * The SPA is a static bundle: the license text of everything compiled into it
 * has to ship with it, because MIT and ISC require their notice to accompany
 * copies and Apache-2.0 requires the license itself. The frontend build derives
 * that list from Vite's module graph and emits `licenses.txt`; these tests cover
 * the path-to-package resolution and the rendered notice.
 */

const repoRoot = path.resolve(__dirname, "..");

/** A real installed package, addressed the way Vite addresses a module. */
function installed(filename: string): string {
  return path.join(repoRoot, filename);
}

test.describe("third-party license collection", () => {
  test("module ids resolve to their package directory", () => {
    expect(packageDirectoryOf("/app/node_modules/googlevideo/dist/index.js")).toBe(
      "/app/node_modules/googlevideo",
    );

    // pnpm's store: the package lives under .pnpm, and the *last* node_modules
    // segment is the package itself.
    expect(
      packageDirectoryOf(
        "/app/node_modules/.pnpm/youtubei.js@18.3.0/node_modules/youtubei.js/dist/src/Innertube.js",
      ),
    ).toBe("/app/node_modules/.pnpm/youtubei.js@18.3.0/node_modules/youtubei.js");

    expect(
      packageDirectoryOf(
        "/app/node_modules/.pnpm/@vue+runtime-dom@3.5.40/node_modules/@vue/runtime-dom/dist/runtime-dom.esm-bundler.js",
      ),
    ).toBe("/app/node_modules/.pnpm/@vue+runtime-dom@3.5.40/node_modules/@vue/runtime-dom");

    // Nested dependency trees: the inner package wins.
    expect(packageDirectoryOf("/app/node_modules/a/node_modules/b/index.js")).toBe(
      "/app/node_modules/a/node_modules/b",
    );

    // Query strings are not part of the path.
    expect(packageDirectoryOf("/app/node_modules/vue/dist/vue.js?v=1")).toBe(
      "/app/node_modules/vue",
    );

    // Everything else is not a package.
    expect(packageDirectoryOf("/app/src/main.ts")).toBeNull();
    expect(packageDirectoryOf("\0virtual:module")).toBeNull();
    expect(packageDirectoryOf("/app/node_modules/")).toBeNull();
  });

  test("collects the license of a bundled package and flags patched ones", () => {
    const packages = collectPackageLicenses([
      installed("node_modules/googlevideo/package.json"),
      installed("node_modules/googlevideo/dist/index.js"),
    ]);

    const googlevideo = packages.find((entry) => entry.name === "googlevideo");
    expect(googlevideo).toBeDefined();
    expect(googlevideo?.license).toBe("MIT");
    expect(googlevideo?.text).toContain("LuanRT");
    expect(googlevideo?.patched).toBe(true);

    // The same package reached twice is one entry.
    expect(packages.filter((entry) => entry.name === "googlevideo")).toHaveLength(1);
  });

  test("includes packages Vite inlines from CSS", () => {
    const packages = collectPackageLicenses([], {
      rootDir: path.join(repoRoot, "packages/frontend"),
    });

    // Tailwind is imported from style.css, so it never appears as a JS module
    // but its output is in the bundle.
    expect(packages.map((entry) => entry.name)).toContain("tailwindcss");
    expect(packages.every((entry) => entry.license !== "UNKNOWN")).toBe(true);
    expect(packages.every((entry) => entry.text.length > 0)).toBe(true);
  });

  test("the rendered notice identifies the app license, packages and changes", () => {
    const notice = renderLicensesFile([
      {
        name: "googlevideo",
        version: "5.0.1",
        license: "MIT",
        text: "MIT License\n\nCopyright (c) 2024 LuanRT",
        patched: true,
      },
      {
        name: "no-license-file",
        version: "1.0.0",
        license: "Apache-2.0",
        text: "",
        patched: false,
      },
    ]);

    expect(notice).toContain("dual-licensed under the Unlicense or the MIT license");
    expect(notice).toContain("googlevideo 5.0.1 — MIT");
    expect(notice).toContain("modified copy");
    expect(notice).toContain("Copyright (c) 2024 LuanRT");
    // A package that ships no license file is reported, not silently omitted.
    expect(notice).toContain("no-license-file 1.0.0 — Apache-2.0");
    expect(notice).toContain("ships no license file");
  });
});
