/**
 * Identity of the build this bundle was produced from.
 *
 * `__APP_COMMIT__` and `__APP_VERSION__` are compile-time constants injected by
 * Vite (`define` in `vite.config.ts`). The commit comes from `YUTOOOB_COMMIT`
 * when the build system provides it — Nix passes the flake's `shortRev` or
 * `dirtyShortRev`, Docker takes a build argument — and otherwise from
 * `git rev-parse` in the checkout. A build from a tarball with neither (the flake
 * source is a git-filtered copy, so `.git` is normally absent there) degrades to
 * `"unknown"` instead of failing.
 */

export interface BuildInfo {
  /** Short git SHA, `…-dirty` when built from a modified tree, or `unknown`. */
  commit: string;
  /** App release version from packages/desktop/package.json. */
  version: string;
  /** Vite mode: `development` for `pnpm dev`, `production` for `pnpm build`. */
  mode: string;
}

export const BUILD_INFO: BuildInfo = {
  commit: __APP_COMMIT__ || "unknown",
  version: __APP_VERSION__ || "unknown",
  mode: import.meta.env.MODE,
};
