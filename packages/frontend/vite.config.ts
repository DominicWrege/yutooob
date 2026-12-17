import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { defineConfig, type Plugin } from "vite";
import vue from "@vitejs/plugin-vue";
import tailwindcss from "@tailwindcss/vite";

import { collectPackageLicenses, renderLicensesFile } from "./build/thirdPartyLicenses";

/**
 * Emit `licenses.txt` next to the bundle: the license text of every package the
 * build compiled in. MIT and ISC require their notice to travel with copies and
 * Apache-2.0 additionally requires the license itself, which a static SPA
 * cannot satisfy from `node_modules` that is not shipped to the browser.
 *
 * The list comes from the module graph, not `package.json` — the dependency
 * tree contains a lot of tooling that never reaches the bundle.
 */
function thirdPartyLicenses(): Plugin {
  const moduleIds = new Set<string>();

  return {
    name: "yutooob:third-party-licenses",
    apply: "build",

    transform(_code, id) {
      if (id.includes("/node_modules/")) moduleIds.add(id);
      return null;
    },

    generateBundle() {
      const packages = collectPackageLicenses(moduleIds, { rootDir: __dirname });
      // An empty list means the module graph changed shape (or the plugin
      // stopped seeing transforms); shipping a bundle with no notices is worse
      // than failing the build.
      if (packages.length === 0) {
        throw new Error("third-party license collection found no bundled packages");
      }
      this.emitFile({
        type: "asset",
        fileName: "licenses.txt",
        source: renderLicensesFile(packages),
      });
    },
  };
}

/**
 * Short commit of the tree this bundle is built from.
 *
 * Precedence:
 *   1. `YUTOOOB_COMMIT` — set by the Nix package (from the flake's
 *      `shortRev`/`dirtyShortRev`) and by Docker (`--build-arg`). The flake
 *      source is a git-filtered copy, so the build cannot ask git itself.
 *   2. `git rev-parse` in the checkout — local `pnpm dev` / `pnpm build`.
 *   3. `unknown` — a tarball with neither. Never fails the build.
 */
function resolveAppCommit(): string {
  const fromEnvironment = process.env.YUTOOOB_COMMIT?.trim();
  if (fromEnvironment) return fromEnvironment;

  const git = (args: string[]): string =>
    execFileSync("git", args, {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();

  try {
    const shortSha = git(["rev-parse", "--short", "HEAD"]);
    if (!/^[0-9a-f]{4,40}$/i.test(shortSha)) return "unknown";
    // Untracked files count: they can end up in the bundle.
    const dirty = git(["status", "--porcelain"]).length > 0;
    return dirty ? `${shortSha}-dirty` : shortSha;
  } catch {
    return "unknown";
  }
}

function resolveAppVersion(): string {
  try {
    // The desktop manifest is the release version; bump-desktop-version.mjs
    // updates it together with Tauri and Cargo on every release.
    const manifest = readFileSync(path.resolve(__dirname, "../desktop/package.json"), "utf8");
    const version = (JSON.parse(manifest) as { version?: unknown }).version;
    return typeof version === "string" && version.length > 0 ? version : "unknown";
  } catch {
    return "unknown";
  }
}

export default defineConfig(({ command }) => ({
  // Relative asset URLs resolve against index.html's <base href>.
  base: command === "build" ? "./" : "/",
  plugins: [vue(), tailwindcss(), thirdPartyLicenses()],
  define: {
    // Playback error reports embed these so a pasted report identifies the
    // build it came from.
    __APP_COMMIT__: JSON.stringify(resolveAppCommit()),
    __APP_VERSION__: JSON.stringify(resolveAppVersion()),
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
  server: {
    port: 5173,
    proxy: {
      "/api": {
        target: "http://localhost:3001",
        changeOrigin: true,
      },
    },
  },
}));
