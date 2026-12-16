#!/usr/bin/env node
/**
 * Stage everything the Tauri shell needs outside of `cargo build`:
 * - the built backend and its production dependency tree,
 * - the built SPA, which the backend serves same-origin,
 * - a copy of Bun named for Tauri's externalBin target triple.
 */
import { execFileSync } from "node:child_process";
import { chmodSync, cpSync, existsSync, mkdirSync, rmSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const desktopRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const repoRoot = path.resolve(desktopRoot, "../..");
const srcTauri = path.join(desktopRoot, "src-tauri");

function run(command, args) {
  execFileSync(command, args, {
    cwd: repoRoot,
    stdio: "inherit",
    // pnpm is a .cmd shim on Windows, which needs a shell to execute.
    shell: process.platform === "win32",
  });
}

run("pnpm", ["--dir", repoRoot, "build"]);

const frontendDist = path.join(repoRoot, "packages/frontend/dist");
const backendDist = path.join(repoRoot, "packages/backend/dist");
if (!existsSync(path.join(backendDist, "index.js"))) {
  throw new Error("backend build did not produce packages/backend/dist/index.js");
}
if (!existsSync(path.join(frontendDist, "index.html"))) {
  throw new Error("frontend build did not produce packages/frontend/dist/index.html");
}

const resources = path.join(srcTauri, "resources");
const backendResource = path.join(resources, "backend");
rmSync(resources, { recursive: true, force: true });
mkdirSync(backendResource, { recursive: true });
// Tauri copies resources by reading through the tree; pnpm's default symlink
// layout would lose the top-level package links. A hoisted tree is larger but
// self-contained.
run(
  "pnpm",
  ["--filter", "@yutooob/backend", "deploy", backendResource, "--prod", "--node-linker=hoisted"],
);

// A deployed package must never carry the developer's runtime configuration or
// database. The desktop app gets its own database in the Tauri app-data folder.
for (const entry of [".env", ".env.example", "data"]) {
  rmSync(path.join(backendResource, entry), { recursive: true, force: true });
}
cpSync(frontendDist, path.join(resources, "frontend"), { recursive: true });

const bun =
  process.env.BUN_BIN ||
  execFileSync(process.platform === "win32" ? "where" : "which", ["bun"], {
    encoding: "utf8",
  })
    .trim()
    .split(/\r?\n/)[0];
const targetTriple = execFileSync("rustc", ["--print", "host-tuple"], {
  encoding: "utf8",
}).trim();
const extension = process.platform === "win32" ? ".exe" : "";
const binaries = path.join(srcTauri, "binaries");
mkdirSync(binaries, { recursive: true });
const sidecar = path.join(binaries, `yutooob-bun-${targetTriple}${extension}`);
rmSync(sidecar, { force: true });
cpSync(bun, sidecar);
if (process.platform !== "win32") {
  chmodSync(sidecar, 0o755);
}

console.log(`Staged Bun sidecar for ${targetTriple}`);
console.log(`  backend:  ${backendResource}`);
console.log(`  frontend: ${path.join(resources, "frontend")}`);
console.log(`  bun:      ${sidecar}`);
