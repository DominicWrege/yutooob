import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { expect, test } from "@playwright/test";

const SCRIPT = path.resolve("scripts/write-updater-manifest.mjs");

function runManifest(assetsDir: string, version = "1.2.3") {
  return spawnSync(
    process.execPath,
    [
      SCRIPT,
      "--assets-dir",
      assetsDir,
      "--version",
      version,
      "--tag",
      `v${version}`,
      "--repo",
      "foldu/yutooob",
    ],
    { encoding: "utf8" },
  );
}

test("the updater manifest points at every installer and carries their signatures", () => {
  const assetsDir = mkdtempSync(path.join(tmpdir(), "yutooob-updater-"));
  const windowsInstaller = "Yutooob_1.2.3_x64-setup.exe";
  const linuxInstaller = "Yutooob_1.2.3_amd64.AppImage";
  const macArmUpdater = "Yutooob_1.2.3_aarch64.app.tar.gz";
  const macIntelUpdater = "Yutooob_1.2.3_x86_64.app.tar.gz";

  try {
    writeFileSync(path.join(assetsDir, windowsInstaller), "windows");
    writeFileSync(path.join(assetsDir, `${windowsInstaller}.sig`), "windows-signature\n");
    writeFileSync(path.join(assetsDir, linuxInstaller), "linux");
    writeFileSync(path.join(assetsDir, `${linuxInstaller}.sig`), "linux-signature\n");
    writeFileSync(path.join(assetsDir, "Yutooob_1.2.3_aarch64.dmg"), "mac-arm");
    writeFileSync(path.join(assetsDir, "Yutooob_1.2.3_x64.dmg"), "mac-intel");
    writeFileSync(path.join(assetsDir, macArmUpdater), "mac-arm");
    writeFileSync(path.join(assetsDir, `${macArmUpdater}.sig`), "mac-arm-signature\n");
    writeFileSync(path.join(assetsDir, macIntelUpdater), "mac-intel");
    writeFileSync(path.join(assetsDir, `${macIntelUpdater}.sig`), "mac-intel-signature\n");

    const result = runManifest(assetsDir);
    expect(result.status, result.stderr).toBe(0);
    const manifest = JSON.parse(readFileSync(path.join(assetsDir, "latest.json"), "utf8"));

    expect(manifest.version).toBe("1.2.3");
    expect(manifest.platforms).toEqual({
      "windows-x86_64": {
        signature: "windows-signature",
        url: `https://github.com/foldu/yutooob/releases/download/v1.2.3/${windowsInstaller}`,
      },
      "linux-x86_64": {
        signature: "linux-signature",
        url: `https://github.com/foldu/yutooob/releases/download/v1.2.3/${linuxInstaller}`,
      },
      "darwin-aarch64": {
        signature: "mac-arm-signature",
        url: `https://github.com/foldu/yutooob/releases/download/v1.2.3/${macArmUpdater}`,
      },
      "darwin-x86_64": {
        signature: "mac-intel-signature",
        url: `https://github.com/foldu/yutooob/releases/download/v1.2.3/${macIntelUpdater}`,
      },
    });
  } finally {
    rmSync(assetsDir, { recursive: true, force: true });
  }
});

test("the updater manifest refuses an installer without its signature", () => {
  const assetsDir = mkdtempSync(path.join(tmpdir(), "yutooob-updater-"));

  try {
    writeFileSync(path.join(assetsDir, "Yutooob_1.2.3_x64-setup.exe"), "windows");
    const result = runManifest(assetsDir);
    expect(result.status).not.toBe(0);
    expect(result.stderr).toMatch(/missing .*\.sig/);
  } finally {
    rmSync(assetsDir, { recursive: true, force: true });
  }
});
