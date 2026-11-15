import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { defineConfig } from "vite";
import vue from "@vitejs/plugin-vue";
import tailwindcss from "@tailwindcss/vite";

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
    const manifest = readFileSync(path.resolve(__dirname, "package.json"), "utf8");
    const version = (JSON.parse(manifest) as { version?: unknown }).version;
    return typeof version === "string" && version.length > 0 ? version : "unknown";
  } catch {
    return "unknown";
  }
}

export default defineConfig({
  plugins: [vue(), tailwindcss()],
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
});
