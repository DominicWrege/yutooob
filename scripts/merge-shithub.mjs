#!/usr/bin/env node
/**
 * Merge changes from the GitHub mirror (`shithub`) into local `master`.
 *
 *   node scripts/merge-shithub.mjs [--remote shithub] [--branch master]
 *
 * Fetches the branch, fast-forwards local master when possible, and otherwise
 * creates a merge commit. Conflicts are left in the working tree for you to
 * resolve. The working tree must be clean and local `master` checked out.
 */
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";

const USAGE = "usage: merge-shithub.mjs [--remote <name>] [--branch <name>]";

let remote = "shithub";
let branch = "master";
const args = process.argv.slice(2);
for (let index = 0; index < args.length; index += 1) {
  const arg = args[index];
  if (arg === "-h" || arg === "--help") {
    console.log(USAGE);
    process.exit(0);
  }
  if (arg === "--remote" || arg === "--branch") {
    const value = args[index + 1];
    if (!value) {
      console.error(`merge-shithub: ${arg} needs a value\n${USAGE}`);
      process.exit(2);
    }
    if (arg === "--remote") remote = value;
    else branch = value;
    index += 1;
    continue;
  }
  console.error(`merge-shithub: unknown argument: ${arg}\n${USAGE}`);
  process.exit(2);
}

function fatal(message) {
  console.error(`merge-shithub: ${message}`);
  process.exit(1);
}

const discovered = spawnSync("git", ["rev-parse", "--show-toplevel"], { encoding: "utf8" });
if (discovered.error) fatal(discovered.error.message);
if (discovered.status !== 0) fatal("not inside a git working tree");
const root = discovered.stdout.trim();

function git(argv, options = {}) {
  return spawnSync("git", argv, { cwd: root, ...options });
}

function output(argv) {
  const result = git(argv, { encoding: "utf8" });
  if (result.error) fatal(result.error.message);
  if (result.status !== 0) {
    fatal((result.stderr || result.stdout || `git ${argv.join(" ")} failed`).trim());
  }
  return result.stdout.trim();
}

const currentBranch = git(["symbolic-ref", "--quiet", "--short", "HEAD"], { encoding: "utf8" });
if (currentBranch.status !== 0) fatal("HEAD is detached; check out master first");
if (currentBranch.stdout.trim() !== "master") {
  fatal(`expected local master, currently on ${currentBranch.stdout.trim()}`);
}

const status = output(["status", "--porcelain"]);
if (status) fatal("working tree is not clean; commit or stash changes first");

// Inside the DSH sandbox, plain ssh cannot use the forwarded agent. Prefer the
// wrapper when present; GIT_SSH_COMMAND still wins for other setups.
const fetchEnv = { ...process.env };
if (!fetchEnv.GIT_SSH_COMMAND) {
  const fwdSsh = path.join(homedir(), ".dsh", "bin", "fwd-ssh");
  if (existsSync(fwdSsh)) fetchEnv.GIT_SSH_COMMAND = fwdSsh;
}

console.log(`merge-shithub: fetching ${remote} ${branch}`);
const fetched = git(["fetch", remote, branch], { env: fetchEnv, stdio: "inherit" });
if (fetched.error) fatal(fetched.error.message);
if (fetched.status !== 0) {
  console.error(`merge-shithub: could not fetch ${remote}/${branch}`);
  if (remote === "shithub") {
    console.error("Is the shithub remote configured? e.g. git remote add shithub git@github.com:foldu/yutooob.git");
  }
  process.exit(fetched.status ?? 1);
}

const head = output(["rev-parse", "HEAD"]);
const incoming = output(["rev-parse", "FETCH_HEAD"]);
if (head === incoming) {
  console.log(`merge-shithub: already up to date with ${remote}/${branch}`);
  process.exit(0);
}

function isAncestor(ancestor, descendant) {
  const result = git(["merge-base", "--is-ancestor", ancestor, descendant]);
  if (result.error) fatal(result.error.message);
  if (result.status === 0) return true;
  if (result.status === 1) return false;
  fatal(`git merge-base failed with exit code ${result.status}`);
}

if (isAncestor(incoming, head)) {
  console.log(`merge-shithub: local master already contains ${remote}/${branch}; nothing to merge`);
  process.exit(0);
}

const fastForward = isAncestor(head, incoming);
const merged = git(
  fastForward ? ["merge", "--ff-only", "FETCH_HEAD"] : ["merge", "--no-edit", "FETCH_HEAD"],
  { stdio: "inherit" },
);
if (merged.error) fatal(merged.error.message);
if (merged.status !== 0) {
  console.error(
    "merge-shithub: merge stopped; resolve conflicts and commit, or run `git merge --abort`",
  );
  process.exit(merged.status ?? 1);
}

console.log(
  `merge-shithub: ${fastForward ? "fast-forwarded" : "merged"} ${remote}/${branch} — now at ${output(["log", "-1", "--oneline"])}`,
);
