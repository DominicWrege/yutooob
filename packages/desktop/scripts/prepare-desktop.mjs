#!/usr/bin/env bun
/**
 * Stage everything the Tauri shell needs outside of `cargo build`:
 * - the bundled backend and its native dependency,
 * - the built SPA, which the backend serves same-origin,
 * - a copy of Bun named for Tauri's externalBin target triple.
 */
import { execFileSync } from "node:child_process";
import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const desktopRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const repoRoot = path.resolve(desktopRoot, "../..");
const srcTauri = path.join(desktopRoot, "src-tauri");

function run(command, args) {
  execFileSync(command, args, {
    cwd: repoRoot,
    stdio: "inherit",
    // pnpm (and .cmd shims) on Windows need a shell to execute.
    shell: process.platform === "win32" && (command === "pnpm" || command.endsWith(".cmd")),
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
run("pnpm", [
  "--filter",
  "@yutooob/backend",
  "deploy",
  backendResource,
  "--prod",
  "--node-linker=hoisted",
]);

// A deployed package must never carry the developer's runtime configuration or
// database. The desktop app gets its own database in the Tauri app-data folder.
for (const entry of [".env", ".env.example", "data"]) {
  rmSync(path.join(backendResource, entry), { recursive: true, force: true });
}

// Bundle the backend into production JS chunks instead of shipping the whole
// hoisted node_modules tree. Native addons cannot be bundled, so keep just the
// packages that contain one.
// This script runs under Bun; `bun` on PATH may be a version-manager shim.
const bun = process.env.BUN_BIN || process.execPath;
const backendEntry = path.join(backendResource, "dist/index.js");
const serverDir = path.join(backendResource, "dist/server");
const bundledBackend = path.join(serverDir, "index.js");
const xhrImpl = path.join(
  backendResource,
  "node_modules/jsdom/lib/jsdom/living/xhr/XMLHttpRequest-impl.js",
);
const xhrWorker = path.join(
  backendResource,
  "node_modules/jsdom/lib/jsdom/living/xhr/xhr-sync-worker.js",
);

// Bun rewrites jsdom's require.resolve("./xhr-sync-worker.js") to an absolute
// build path. Resolve it at runtime beside the bundled entry instead, and
// bundle the worker as a second entry with code splitting.
const xhrImplSource = readFileSync(xhrImpl, "utf8");
const declaration = 'const syncWorkerFile = require.resolve("./xhr-sync-worker.js");\n\n';
const workerUse = "syncWorker = new Worker(syncWorkerFile);";
if (!xhrImplSource.includes(declaration) || !xhrImplSource.includes(workerUse)) {
  throw new Error("unexpected jsdom sync XHR worker layout");
}
writeFileSync(
  xhrImpl,
  xhrImplSource
    .replace(declaration, "")
    .replace(
      workerUse,
      'syncWorker = new Worker(new URL("./xhr-sync-worker.js", import.meta.url));',
    ),
);

mkdirSync(serverDir, { recursive: true });
run(bun, [
  "build",
  backendEntry,
  xhrWorker,
  "--target=bun",
  "--production",
  "--splitting",
  "--outdir",
  serverDir,
  "--entry-naming=[name].js",
]);

function findNativePackages(nodeModulesDir) {
  const packages = new Set();
  const visit = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        visit(full);
      } else if (entry.isFile() && entry.name.endsWith(".node")) {
        let packageDir = path.dirname(full);
        while (
          packageDir.startsWith(nodeModulesDir) &&
          !existsSync(path.join(packageDir, "package.json"))
        ) {
          packageDir = path.dirname(packageDir);
        }
        if (existsSync(path.join(packageDir, "package.json"))) {
          packages.add(path.relative(nodeModulesDir, packageDir));
        }
      }
    }
  };
  visit(nodeModulesDir);
  return [...packages];
}

const nodeModules = path.join(backendResource, "node_modules");
const nativePackages = findNativePackages(nodeModules);
if (nativePackages.length === 0) {
  throw new Error("backend deploy did not contain a native .node dependency");
}

const staging = mkdtempSync(path.join(tmpdir(), "yutooob-backend-"));
try {
  cpSync(serverDir, path.join(staging, "server"), { recursive: true });
  for (const packageDir of nativePackages) {
    const destination = path.join(staging, "node_modules", packageDir);
    mkdirSync(path.dirname(destination), { recursive: true });
    cpSync(path.join(nodeModules, packageDir), destination, { recursive: true });
  }

  // Keep migrations; everything else is either in the bundle or native above.
  for (const entry of readdirSync(backendResource)) {
    if (entry === "drizzle") continue;
    rmSync(path.join(backendResource, entry), { recursive: true, force: true });
  }
  mkdirSync(serverDir, { recursive: true });
  cpSync(path.join(staging, "server"), serverDir, { recursive: true });
  cpSync(path.join(staging, "node_modules"), path.join(backendResource, "node_modules"), {
    recursive: true,
  });
  if (!existsSync(path.join(backendResource, "drizzle"))) {
    throw new Error("backend deploy did not include the drizzle migrations");
  }
} finally {
  rmSync(staging, { recursive: true, force: true });
}

cpSync(frontendDist, path.join(resources, "frontend"), { recursive: true });

const targetTriple = execFileSync("rustc", ["--print", "host-tuple"], {
  encoding: "utf8",
}).trim();
const extension = process.platform === "win32" ? ".exe" : "";
const binaries = path.join(srcTauri, "binaries");
mkdirSync(binaries, { recursive: true });
const sidecar = path.join(binaries, `yutooob-bun-${targetTriple}${extension}`);
rmSync(sidecar, { force: true });
cpSync(bun, sidecar, { dereference: true });
if (process.platform !== "win32") {
  chmodSync(sidecar, 0o755);
}

console.log(`Staged Bun sidecar for ${targetTriple}`);
console.log(`  backend:  ${backendResource}`);
console.log(
  `  bundle:   ${bundledBackend} (server dir ${serverDir}; ${readdirSync(serverDir).length} files; native: ${nativePackages.join(", ")})`,
);
console.log(`  frontend: ${path.join(resources, "frontend")}`);
console.log(`  bun:      ${sidecar}`);
