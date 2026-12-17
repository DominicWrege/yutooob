#!/usr/bin/env bun
// Runs a command inside the flake's dev shell on NixOS, where the Tauri CLI and
// the webview build need its libraries. Elsewhere it runs the command directly.
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const [command, ...args] = process.argv.slice(2);

const needsShell =
  process.platform === "linux" && existsSync("/etc/NIXOS") && !process.env.IN_NIX_SHELL;
const [cmd, cmdArgs] = needsShell
  ? ["nix", ["develop", repoRoot, "--command", command, ...args]]
  : [command, args];

const result = spawnSync(cmd, cmdArgs, {
  stdio: "inherit",
  shell: process.platform === "win32",
});
if (result.error) {
  throw result.error;
}
process.exit(result.status ?? 1);
