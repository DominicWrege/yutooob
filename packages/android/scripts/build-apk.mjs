#!/usr/bin/env bun
/**
 * Build the Yutooob Android APK without Gradle or AndroidX:
 *
 * - build the SPA and backend with pnpm
 * - bundle the backend with Bun and stage the runtime assets
 * - package the two Bun Android binaries as native libraries
 * - compile resources and Java with aapt2/javac, dex with d8
 * - zip, align, and sign the APK
 *
 * Required: ANDROID_HOME (platform 35 + build-tools 35.0.0), a JDK on PATH,
 * zip, and the Bun Android binaries (cached or supplied through
 * BUN_ANDROID_ARM64 / BUN_ANDROID_X64).
 */
import { execFileSync } from "node:child_process";
import {
  chmodSync,
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  rmSync,
  statSync,
} from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const androidRoot = path.resolve(scriptDir, "..");
const repoRoot = path.resolve(androidRoot, "../..");
const appDir = path.join(androidRoot, "app");
const buildDir = path.join(androidRoot, "build");
const args = new Set(process.argv.slice(2));
const skipJsBuild = args.has("--skip-js-build");

const BUN_ANDROID_VERSION = "1.4.4";
const ANDROID_BUILD_TOOLS_VERSION = process.env.ANDROID_BUILD_TOOLS || "35.0.0";
const ANDROID_PLATFORM = process.env.ANDROID_PLATFORM || "android-35";

function fail(message) {
  console.error(`android: ${message}`);
  process.exit(1);
}

function run(command, commandArgs, options = {}) {
  if (args.has("--verbose")) console.log(`+ ${command} ${commandArgs.join(" ")}`);
  execFileSync(command, commandArgs, { stdio: "inherit", ...options });
}

function findAndroidHome() {
  if (process.env.ANDROID_HOME) return process.env.ANDROID_HOME;
  if (process.env.ANDROID_SDK_ROOT) return process.env.ANDROID_SDK_ROOT;
  for (const candidate of [
    path.join(homedir(), "Android/Sdk"),
    path.join(homedir(), ".cache/android-sdk"),
  ]) {
    if (existsSync(candidate)) return candidate;
  }
  fail("ANDROID_HOME is not set and no Android SDK was found");
}

const androidHome = findAndroidHome();
const buildToolsDir = path.join(androidHome, "build-tools", ANDROID_BUILD_TOOLS_VERSION);
const platformJar = path.join(androidHome, "platforms", ANDROID_PLATFORM, "android.jar");
for (const [name, value] of [
  ["android.jar", platformJar],
  ["aapt2", path.join(buildToolsDir, "aapt2")],
  ["d8", path.join(buildToolsDir, "d8")],
  ["zipalign", path.join(buildToolsDir, "zipalign")],
  ["apksigner", path.join(buildToolsDir, "apksigner")],
]) {
  if (!existsSync(value)) fail(`missing ${name} at ${value}`);
}

const javaBin = process.env.JAVA_HOME ? path.join(process.env.JAVA_HOME, "bin") : "";
const env = {
  ...process.env,
  PATH: javaBin ? `${javaBin}${path.delimiter}${process.env.PATH ?? ""}` : (process.env.PATH ?? ""),
};
const jdkTool = (name) => (javaBin ? path.join(javaBin, name) : name);

function runWithPaths(command, commandArgs, options = {}) {
  if (args.has("--verbose")) console.log(`+ ${command} ${commandArgs.join(" ")}`);
  execFileSync(command, commandArgs, { stdio: "inherit", env, ...options });
}

function walkFiles(dir, predicate, result = []) {
  if (!existsSync(dir)) return result;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkFiles(full, predicate, result);
    else if (predicate(full)) result.push(full);
  }
  return result;
}

function jsdomWorkerPatchPlugin() {
  const declaration = 'const syncWorkerFile = require.resolve("./xhr-sync-worker.js");\n\n';
  const workerUse = "syncWorker = new Worker(syncWorkerFile);";
  return {
    name: "jsdom-xhr-worker",
    setup(build) {
      build.onLoad({ filter: /XMLHttpRequest-impl\.js$/ }, async ({ path: filePath }) => {
        const source = await Bun.file(filePath).text();
        if (!source.includes(declaration) || !source.includes(workerUse)) {
          throw new Error("unexpected jsdom sync XHR layout");
        }
        return {
          contents: source
            .replace(declaration, "")
            .replace(
              workerUse,
              'syncWorker = new Worker(new URL("./xhr-sync-worker.js", import.meta.url));',
            ),
          loader: "js",
        };
      });
    },
  };
}

function androidExternalsPlugin() {
  return {
    name: "android-externals",
    setup(build) {
      build.onResolve(
        { filter: /^(@libsql\/client|drizzle-orm\/libsql(?:\/migrator)?|libsql)$/ },
        ({ path: specifier }) => ({ path: specifier, external: true }),
      );
    },
  };
}

async function bundleBackend() {
  const backendEntry = path.join(repoRoot, "packages/backend/dist/index.js");
  if (!existsSync(backendEntry))
    fail("backend build did not produce packages/backend/dist/index.js");
  const workerPath = path.join(
    repoRoot,
    "packages/backend/node_modules/jsdom/lib/jsdom/living/xhr/xhr-sync-worker.js",
  );
  if (!existsSync(workerPath)) fail(`missing jsdom worker at ${workerPath}`);

  const serverOut = path.join(buildDir, "server");
  rmSync(serverOut, { recursive: true, force: true });
  mkdirSync(serverOut, { recursive: true });
  const result = await Bun.build({
    entrypoints: [backendEntry, workerPath],
    target: "bun",
    splitting: true,
    define: { "process.env.NODE_ENV": JSON.stringify("production") },
    outdir: serverOut,
    naming: {
      entry: "[name].js",
      chunk: "[name]-[hash].js",
      asset: "[name]-[hash][ext]",
    },
    plugins: [jsdomWorkerPatchPlugin(), androidExternalsPlugin()],
  });
  if (!result.success) {
    for (const log of result.logs) console.error(log);
    fail("Bun.build failed for the backend");
  }
  for (const required of ["index.js", "xhr-sync-worker.js"]) {
    if (!existsSync(path.join(serverOut, required))) {
      fail(`backend bundle missing ${required}; got ${readdirSync(serverOut).join(", ")}`);
    }
  }
}

async function bunAndroidPath(abi) {
  const asset = abi === "arm64-v8a" ? "bun-linux-aarch64-android" : "bun-linux-x64-android";
  const envName = abi === "arm64-v8a" ? "BUN_ANDROID_ARM64" : "BUN_ANDROID_X64";
  const supplied = process.env[envName];
  if (supplied) {
    if (!existsSync(supplied)) fail(`${envName} points to a missing file: ${supplied}`);
    return supplied;
  }
  const cacheRoot = path.join(homedir(), ".cache/yutooob-android/bun");
  const binary = path.join(cacheRoot, asset, asset, "bun");
  if (existsSync(binary)) return binary;

  const url = `https://github.com/oven-sh/bun/releases/download/bun-v${BUN_ANDROID_VERSION}/${asset}.zip`;
  const zipPath = path.join(cacheRoot, `${asset}.zip`);
  mkdirSync(cacheRoot, { recursive: true });
  console.log(`android: downloading ${url}`);
  const response = await fetch(url);
  if (!response.ok) fail(`downloading ${url} failed: HTTP ${response.status}`);
  await Bun.write(zipPath, response);
  run("unzip", ["-qo", zipPath, "-d", path.join(cacheRoot, asset)]);
  if (!existsSync(binary)) fail(`Bun Android archive did not contain ${asset}/bun`);
  return binary;
}

async function stageAssets() {
  rmSync(buildDir, { recursive: true, force: true });
  mkdirSync(buildDir, { recursive: true });

  if (!skipJsBuild) {
    run("pnpm", ["--filter", "@yutooob/backend", "build"], { cwd: repoRoot });
    run("pnpm", ["--filter", "@yutooob/frontend", "build"], { cwd: repoRoot });
  }

  await bundleBackend();

  const runtimeDir = path.join(buildDir, "assets", "runtime");
  const backendRuntime = path.join(runtimeDir, "backend");
  mkdirSync(path.join(backendRuntime, "dist"), { recursive: true });
  cpSync(path.join(buildDir, "server"), path.join(backendRuntime, "dist/server"), {
    recursive: true,
  });
  cpSync(path.join(repoRoot, "packages/backend/drizzle"), path.join(backendRuntime, "drizzle"), {
    recursive: true,
  });

  const frontendDist = path.join(repoRoot, "packages/frontend/dist");
  if (!existsSync(path.join(frontendDist, "index.html"))) {
    fail("frontend build did not produce packages/frontend/dist/index.html");
  }
  cpSync(frontendDist, path.join(runtimeDir, "frontend"), { recursive: true });

  const jniLibs = path.join(buildDir, "jniLibs");
  for (const [abi, source] of [
    ["arm64-v8a", await bunAndroidPath("arm64-v8a")],
    ["x86_64", await bunAndroidPath("x86_64")],
  ]) {
    const destination = path.join(jniLibs, abi, "libbun.so");
    mkdirSync(path.dirname(destination), { recursive: true });
    copyFileSync(source, destination);
    chmodSync(destination, 0o755);
  }

  const resDir = path.join(buildDir, "res");
  cpSync(path.join(appDir, "res"), resDir, { recursive: true });
  const iconDir = path.join(repoRoot, "packages/desktop/src-tauri/icons/android");
  if (existsSync(iconDir)) {
    cpSync(iconDir, resDir, { recursive: true, force: true });
  } else {
    fail(`missing Android icon resources at ${iconDir}`);
  }
}

function buildApk() {
  const resDir = path.join(buildDir, "res");
  const assetsDir = path.join(buildDir, "assets");
  const jniLibs = path.join(buildDir, "jniLibs");
  const manifest = path.join(appDir, "AndroidManifest.xml");
  const resZip = path.join(buildDir, "resources.zip");
  const resourcesApk = path.join(buildDir, "resources.apk");
  const genDir = path.join(buildDir, "gen");
  const classesDir = path.join(buildDir, "classes");
  const dexDir = path.join(buildDir, "dex");
  const apkRoot = path.join(buildDir, "apk-root");
  const alignedApk = path.join(buildDir, "aligned.apk");
  const unsignedApk = path.join(buildDir, "unsigned.apk");
  const signedApk = path.join(buildDir, "yutooob-android.apk");
  const aapt2 = path.join(buildToolsDir, "aapt2");
  const d8 = path.join(buildToolsDir, "d8");
  const zipalign = path.join(buildToolsDir, "zipalign");
  const apksigner = path.join(buildToolsDir, "apksigner");

  for (const dir of [genDir, classesDir, dexDir, apkRoot]) {
    rmSync(dir, { recursive: true, force: true });
    mkdirSync(dir, { recursive: true });
  }

  runWithPaths(aapt2, ["compile", "--dir", resDir, "-o", resZip]);
  runWithPaths(aapt2, [
    "link",
    "-o",
    resourcesApk,
    "-I",
    platformJar,
    "--manifest",
    manifest,
    "--auto-add-overlay",
    "-R",
    resZip,
    "--java",
    genDir,
    "-A",
    assetsDir,
  ]);

  const javaFiles = [
    ...walkFiles(path.join(appDir, "java"), (file) => file.endsWith(".java")),
    ...walkFiles(genDir, (file) => file.endsWith(".java")),
  ];
  runWithPaths(jdkTool("javac"), [
    "-encoding",
    "UTF-8",
    "-source",
    "11",
    "-target",
    "11",
    "-Xlint:-options",
    "-classpath",
    platformJar,
    "-d",
    classesDir,
    ...javaFiles,
  ]);

  const classesJar = path.join(buildDir, "classes.jar");
  runWithPaths(jdkTool("jar"), ["cf", classesJar, "-C", classesDir, "."]);
  // Both launchers use `#!/bin/bash`, which does not exist on NixOS.
  runWithPaths("bash", [
    d8,
    "--release",
    "--lib",
    platformJar,
    "--min-api",
    "28",
    "--output",
    dexDir,
    classesJar,
  ]);
  if (!existsSync(path.join(dexDir, "classes.dex"))) fail("d8 did not produce classes.dex");

  copyFileSync(path.join(dexDir, "classes.dex"), path.join(apkRoot, "classes.dex"));
  for (const abi of ["arm64-v8a", "x86_64"]) {
    const source = path.join(jniLibs, abi, "libbun.so");
    const destination = path.join(apkRoot, "lib", abi, "libbun.so");
    mkdirSync(path.dirname(destination), { recursive: true });
    copyFileSync(source, destination);
  }
  run("zip", ["-q", "-r", resourcesApk, "classes.dex", "lib"], { cwd: apkRoot });
  copyFileSync(resourcesApk, unsignedApk);

  runWithPaths(zipalign, ["-f", "-p", "4", unsignedApk, alignedApk]);

  // Keep the debug signing key across rebuilds so `adb install -r` updates the
  // app instead of failing on a signature mismatch.
  const debugKeystore = path.join(androidRoot, "debug.keystore");
  if (!existsSync(debugKeystore)) {
    runWithPaths(jdkTool("keytool"), [
      "-genkeypair",
      "-keystore",
      debugKeystore,
      "-storepass",
      "android",
      "-keypass",
      "android",
      "-alias",
      "androiddebugkey",
      "-keyalg",
      "RSA",
      "-keysize",
      "2048",
      "-validity",
      "10000",
      "-dname",
      "CN=Android Debug,O=Android,C=US",
    ]);
  }
  runWithPaths("bash", [
    apksigner,
    "sign",
    "--ks",
    debugKeystore,
    "--ks-pass",
    "pass:android",
    "--key-pass",
    "pass:android",
    "--min-sdk-version",
    "28",
    "--out",
    signedApk,
    alignedApk,
  ]);
  runWithPaths("bash", [apksigner, "verify", "--verbose", signedApk]);

  const size = statSync(signedApk).size;
  console.log(`android: built ${signedApk} (${(size / (1024 * 1024)).toFixed(1)} MiB)`);
}

await stageAssets();
buildApk();
