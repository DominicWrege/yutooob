#!/usr/bin/env node
/**
 * Bump the desktop app version everywhere it is recorded. The Tauri config is
 * the source of truth; the package manifest and Cargo metadata are kept in
 * lockstep so the release commit and build agree.
 */
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const tauriConfigPath = path.join(repoRoot, "packages/desktop/src-tauri/tauri.conf.json");
const desktopPackagePath = path.join(repoRoot, "packages/desktop/package.json");
const cargoTomlPath = path.join(repoRoot, "packages/desktop/src-tauri/Cargo.toml");
const cargoLockPath = path.join(repoRoot, "packages/desktop/src-tauri/Cargo.lock");

const [target, ...flags] = process.argv.slice(2);
const dryRun = flags.includes("--dry-run");
const bump = {
  major: (major, minor, patch) => [major + 1, 0, 0],
  minor: (major, minor, patch) => [major, minor + 1, 0],
  patch: (major, minor, patch) => [major, minor, patch + 1],
}[target];

if (!bump) {
  console.error("usage: bump-desktop-version.mjs major|minor|patch [--dry-run]");
  process.exit(2);
}

const tauriConfig = readFileSync(tauriConfigPath, "utf8");
const desktopPackage = readFileSync(desktopPackagePath, "utf8");
const cargoToml = readFileSync(cargoTomlPath, "utf8");
const cargoLock = readFileSync(cargoLockPath, "utf8");

function cargoPackage(text) {
  const section = /\[package\]([\s\S]*?)(?=\r?\n\[|$)/.exec(text)?.[1];
  if (!section) throw new Error("Cargo.toml has no [package] section");
  const name = /^name\s*=\s*"([^"]+)"/m.exec(section)?.[1];
  const version = /^version\s*=\s*"([^"]+)"/m.exec(section)?.[1];
  if (!name || !version) throw new Error("Cargo.toml package is missing name or version");
  return { name, version };
}

const versions = {
  "tauri.conf.json": JSON.parse(tauriConfig).version,
  "package.json": JSON.parse(desktopPackage).version,
  "Cargo.toml": cargoPackage(cargoToml).version,
};
const current = versions["tauri.conf.json"];
const mismatched = Object.entries(versions).filter(([, version]) => version !== current);
if (mismatched.length > 0) {
  console.error(
    `desktop versions disagree: ${Object.entries(versions)
      .map(([file, version]) => `${file}=${version}`)
      .join(", ")}`,
  );
  process.exit(1);
}

const semver = /^(\d+)\.(\d+)\.(\d+)$/.exec(current);
if (!semver) {
  console.error(`desktop version ${current} is not X.Y.Z`);
  process.exit(1);
}

const [major, minor, patch] = semver.slice(1).map(Number);
const next = bump(major, minor, patch).join(".");

function replaceJsonVersion(text) {
  const matches = text.match(/"version":\s*"[^"]+"/g) ?? [];
  if (matches.length !== 1) throw new Error("expected exactly one JSON version field");
  return text.replace(/("version":\s*")[^"]+(")/, `$1${next}$2`);
}

function replaceCargoVersion(text) {
  const pattern = /(\[package\][\s\S]*?^version\s*=\s*")[^"]+(")/m;
  if (!pattern.test(text)) throw new Error("Cargo.toml package version not found");
  return text.replace(pattern, `$1${next}$2`);
}

function replaceLockVersion(text, packageName) {
  const escaped = packageName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const pattern = new RegExp(
    `(\\[\\[package\\]\\]\\r?\\nname = "${escaped}"\\r?\\nversion = ")[^"]+(")`,
  );
  if (!pattern.test(text)) throw new Error("Cargo.lock package version not found");
  return text.replace(pattern, `$1${next}$2`);
}

const updated = {
  [tauriConfigPath]: replaceJsonVersion(tauriConfig),
  [desktopPackagePath]: replaceJsonVersion(desktopPackage),
  [cargoTomlPath]: replaceCargoVersion(cargoToml),
  [cargoLockPath]: replaceLockVersion(cargoLock, cargoPackage(cargoToml).name),
};

if (!dryRun) {
  for (const [file, text] of Object.entries(updated)) {
    writeFileSync(file, text);
  }
}

console.log(next);
