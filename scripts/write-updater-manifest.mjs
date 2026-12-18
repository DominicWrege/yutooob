#!/usr/bin/env node
/**
 * Build the static updater manifest for a desktop release.
 *
 * Tauri's updater reads `latest.json` from the GitHub release and verifies the
 * installer with the public key compiled into the app. The release job passes
 * both platform installers and their `.sig` files to this script.
 */
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

function required(args, name) {
  const index = args.indexOf(`--${name}`);
  const value = index >= 0 ? args[index + 1] : undefined;
  if (!value) throw new Error(`missing --${name}`);
  return value;
}

function assetFor(assetsDir, assets, fileName, platform) {
  if (!fileName) throw new Error(`missing installer for ${platform}`);
  const signatureFile = `${fileName}.sig`;
  if (!assets.includes(signatureFile)) throw new Error(`missing ${signatureFile}`);
  return {
    signature: readFileSync(path.join(assetsDir, signatureFile), "utf8").trim(),
    fileName,
  };
}

/**
 * Write `latest.json` into `assetsDir` and return the manifest object.
 */
export function writeUpdaterManifest({ assetsDir, version, tag, repo }) {
  const assets = readdirSync(assetsDir);
  const windowsInstaller = assets.find((asset) => /\.exe$/i.test(asset));
  const linuxInstaller = assets.find((asset) => /\.AppImage$/i.test(asset));
  const baseUrl = `https://github.com/${repo}/releases/download/${encodeURIComponent(tag)}`;

  const platforms = {};
  if (windowsInstaller) {
    const asset = assetFor(assetsDir, assets, windowsInstaller, "windows-x86_64");
    platforms["windows-x86_64"] = {
      signature: asset.signature,
      url: `${baseUrl}/${encodeURIComponent(asset.fileName)}`,
    };
  }
  if (linuxInstaller) {
    const asset = assetFor(assetsDir, assets, linuxInstaller, "linux-x86_64");
    platforms["linux-x86_64"] = {
      signature: asset.signature,
      url: `${baseUrl}/${encodeURIComponent(asset.fileName)}`,
    };
  }
  for (const { platform, pattern } of [
    { platform: "darwin-aarch64", pattern: /_aarch64\.app\.tar\.gz$/i },
    { platform: "darwin-x86_64", pattern: /_(?:x86_64|x64)\.app\.tar\.gz$/i },
  ]) {
    const matches = assets.filter((asset) => pattern.test(asset));
    if (matches.length > 1) {
      throw new Error(`multiple installers for ${platform}: ${matches.join(", ")}`);
    }
    if (matches.length === 1) {
      const asset = assetFor(assetsDir, assets, matches[0], platform);
      platforms[platform] = {
        signature: asset.signature,
        url: `${baseUrl}/${encodeURIComponent(asset.fileName)}`,
      };
    }
  }
  if (Object.keys(platforms).length === 0) {
    throw new Error(`no desktop installers found in ${assetsDir}`);
  }

  const manifest = {
    version,
    pub_date: new Date().toISOString(),
    platforms,
  };
  writeFileSync(path.join(assetsDir, "latest.json"), `${JSON.stringify(manifest, null, 2)}\n`);
  return manifest;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  const manifest = writeUpdaterManifest({
    assetsDir: required(args, "assets-dir"),
    version: required(args, "version"),
    tag: required(args, "tag"),
    repo: required(args, "repo"),
  });
  console.log(
    `Wrote updater manifest for ${manifest.version} with ${Object.keys(manifest.platforms).join(", ")}`,
  );
}
