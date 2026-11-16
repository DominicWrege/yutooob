import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

/**
 * Generates the third-party license notice that ships with the web app.
 *
 * The SPA is a static bundle, so the license texts of everything compiled into
 * it have to travel with it: MIT and ISC require their copyright and
 * permission notice to accompany copies, and Apache-2.0 additionally requires
 * a copy of the license for any distribution. Vite gives us the module graph,
 * so the list is derived from what the build actually included rather than
 * from `package.json` (which would over-report: the frontend's dependency tree
 * drags in CLI tooling such as `shadcn-vue`'s eslint stack that never reaches
 * the bundle).
 */

/** Filenames a package may use for its license, in the order we prefer them. */
const LICENSE_FILENAMES = [
  "LICENSE",
  "LICENSE.md",
  "LICENSE.txt",
  "LICENCE",
  "LICENCE.md",
  "LICENCE.txt",
  "COPYING",
  "COPYING.md",
  "COPYING.txt",
  "NOTICE",
  "NOTICE.md",
  "LICENSE-MIT",
  "LICENSE-APACHE",
];

/** Build-time code whose output is inlined into the bundle by Vite. */
const INLINED_PACKAGES = ["tailwindcss", "tw-animate-css", "shadcn-vue"];

/** Packages Yutooob patches; the notice has to say so. */
const PATCHED_PACKAGES = ["googlevideo"];

export interface BundledPackage {
  name: string;
  version: string;
  /** SPDX identifier as declared by the package (never empty). */
  license: string;
  /** The package's own license text, or "" when upstream ships none. */
  text: string;
  /** True when Yutooob ships a modified copy of the package. */
  patched: boolean;
}

export interface CollectOptions {
  /** Directory whose `node_modules` resolves {@link INLINED_PACKAGES}. */
  rootDir?: string;
}

/**
 * Map an absolute module id to its package directory.
 *
 * Handles pnpm's layout (`node_modules/.pnpm/<pkg>@<version>/node_modules/<pkg>/
 * …`) by taking the *last* `node_modules` segment, which is also the right one
 * for nested trees.
 */
export function packageDirectoryOf(moduleId: string): string | null {
  const clean = moduleId.split("?")[0]?.split("#")[0] ?? "";
  if (clean.startsWith("\0")) return null;

  const marker = `${path.sep}node_modules${path.sep}`;
  const index = clean.lastIndexOf(marker);
  if (index === -1) return null;

  const segments = clean.slice(index + marker.length).split(path.sep);
  const first = segments[0];
  if (!first) return null;

  const name = first.startsWith("@") ? `${first}/${segments[1] ?? ""}` : first;
  if (!name || name.endsWith("/")) return null;

  return path.join(clean.slice(0, index + marker.length), name);
}

function declaredLicense(manifest: { license?: unknown; licenses?: unknown }): string {
  const { license } = manifest;
  if (typeof license === "string" && license.trim() !== "") return license.trim();
  if (license && typeof license === "object" && "type" in license) {
    const type = (license as { type?: unknown }).type;
    if (typeof type === "string") return type;
  }
  if (Array.isArray(manifest.licenses)) {
    const ids = manifest.licenses
      .map((entry) =>
        typeof entry === "string" ? entry : ((entry as { type?: unknown })?.type ?? null),
      )
      .filter((entry): entry is string => typeof entry === "string");
    if (ids.length > 0) return ids.join(" OR ");
  }
  return "UNKNOWN";
}

function readLicenseText(packageDir: string): string {
  const texts: string[] = [];
  for (const filename of LICENSE_FILENAMES) {
    const file = path.join(packageDir, filename);
    if (!existsSync(file)) continue;
    texts.push(
      readFileSync(file, "utf8")
        .replace(/^\uFEFF/, "")
        .replace(/\r\n/g, "\n")
        .trim(),
    );
  }
  return texts.join("\n\n");
}

function readPackage(packageDir: string): BundledPackage | null {
  const manifestPath = path.join(packageDir, "package.json");
  if (!existsSync(manifestPath)) return null;

  let manifest: { name?: unknown; version?: unknown; license?: unknown; licenses?: unknown };
  try {
    manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
  } catch {
    return null;
  }

  const name = typeof manifest.name === "string" ? manifest.name : path.basename(packageDir);
  const version = typeof manifest.version === "string" ? manifest.version : "0.0.0";
  return {
    name,
    version,
    license: declaredLicense(manifest),
    text: readLicenseText(packageDir),
    patched: PATCHED_PACKAGES.includes(name),
  };
}

/**
 * Collect the licenses of every package that contributed a module to the
 * bundle, plus the packages Vite inlines as CSS.
 *
 * Duplicate modules of the same package are collapsed; the result is sorted so
 * the emitted file is stable across builds.
 */
export function collectPackageLicenses(
  moduleIds: Iterable<string>,
  options: CollectOptions = {},
): BundledPackage[] {
  const found = new Map<string, BundledPackage>();

  const add = (directory: string | null) => {
    if (directory === null) return;
    const pkg = readPackage(directory);
    if (pkg === null) return;
    const key = `${pkg.name}@${pkg.version}`;
    if (!found.has(key)) found.set(key, pkg);
  };

  for (const id of moduleIds) add(packageDirectoryOf(id));

  const rootNodeModules = path.join(options.rootDir ?? process.cwd(), "node_modules");
  for (const name of INLINED_PACKAGES) {
    add(path.join(rootNodeModules, name));
  }

  return [...found.values()].sort(
    (a, b) => a.name.localeCompare(b.name) || a.version.localeCompare(b.version),
  );
}

/** Render the notice file served as `/licenses.txt`. */
export function renderLicensesFile(packages: readonly BundledPackage[]): string {
  const lines: string[] = [
    "Yutooob — third-party software notices",
    "======================================",
    "",
    "Yutooob itself is dual-licensed under the Unlicense or the MIT license",
    "(see LICENSE in the source distribution). It is built on the third-party",
    "packages below; each entry reproduces that package's own license text.",
    "This file is generated by the frontend build.",
    "",
    `Packages: ${packages.length}`,
    "",
  ];

  for (const pkg of packages) {
    const header = `${pkg.name} ${pkg.version} — ${pkg.license}`;
    lines.push(
      "=".repeat(Math.min(header.length, 78)),
      header,
      "=".repeat(Math.min(header.length, 78)),
      "",
    );
    if (pkg.patched) {
      lines.push(
        "Yutooob ships a modified copy of this package; the modification is",
        "described in patches/README.md and the package remains under the",
        "license reproduced below.",
        "",
      );
    }
    if (pkg.text === "") {
      lines.push(
        "Upstream ships no license file with this package. It declares the",
        `license "${pkg.license}" in its package.json; the full text is`,
        "available from the package's repository.",
        "",
      );
    } else {
      lines.push(pkg.text, "");
    }
  }

  return lines.join("\n");
}
