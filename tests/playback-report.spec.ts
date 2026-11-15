import { execFileSync } from "node:child_process";

import { expect, test } from "@playwright/test";

/**
 * Playback error reports are the debugging breadcrumb for SABR/Shaka failures:
 * one copyable block that names the build commit, the Shaka error and the
 * player state.
 *
 * A real Shaka failure depends on YouTube's streaming behaviour, so the page
 * exposes a development-only hook that routes a synthetic fatal error through
 * exactly the same code path as `player.error` / `streaming.failureCallback`.
 * Everything after that point — report building, redaction, the console block,
 * the overlay and the clipboard — is the production path.
 */

const VIDEO_ID = "dQw4w9WgXcQ";

/**
 * The commit the bundle should report. CI runs the suite from a copied tree that
 * may not carry `.git`, so a missing checkout means "cannot predict" rather than
 * a failure; the test then only asserts that some commit is present.
 */
function expectedCommit(): string | null {
  const fromEnvironment = process.env.YUTOOOB_COMMIT?.trim();
  if (fromEnvironment) return fromEnvironment;

  try {
    return execFileSync("git", ["rev-parse", "--short", "HEAD"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch {
    return null;
  }
}

test.describe("Playback error report", () => {
  // `navigator.clipboard.readText()` needs the permission in headless Chromium.
  test.use({ permissions: ["clipboard-read", "clipboard-write"] });

  test("fatal player error yields one copyable report with build and error context", async ({
    page,
  }) => {
    test.setTimeout(120_000);

    const consoleErrors: string[] = [];
    page.on("console", (message) => {
      if (message.type() === "error") consoleErrors.push(message.text());
    });

    await page.goto(`/watch?v=${VIDEO_ID}`);
    await expect(page.locator("#player-container")).toBeVisible({ timeout: 30_000 });

    // The composable registers the hook on mount; wait until it has started
    // playing this video so the report has a video id.
    await expect
      .poll(
        () =>
          page.evaluate(
            () =>
              (window as any).__yutooobPlaybackDebug?.context() as
                | { videoId: string | null }
                | undefined,
          ),
        { timeout: 60_000 },
      )
      .toMatchObject({ videoId: VIDEO_ID });

    await page.evaluate(() => (window as any).__yutooobPlaybackDebug.fail());

    const overlay = page.getByTestId("player-error-overlay");
    await expect(overlay).toBeVisible();

    const report: string = await page.evaluate(
      () => ((window as any).__yutooobPlaybackError as string | undefined) ?? "",
    );

    // Versioned header, so a pasted block always says which format it is.
    expect(report.startsWith("# yutooob playback report v1")).toBe(true);

    // Build context: in dev the commit comes from `git rev-parse`; builds
    // outside a checkout degrade to `unknown` instead of failing.
    const commit = expectedCommit();
    if (commit) {
      expect(report).toMatch(new RegExp(`^commit: ${commit}(?:-dirty)?$`, "m"));
    } else {
      expect(report).toMatch(/^commit: [\w.-]+$/m);
    }
    expect(report).toMatch(/^mode: development$/m);
    expect(report).toMatch(/^shaka: v4\.\d+\.\d+$/m);

    // Page and Shaka error payload.
    expect(report).toContain(`videoId: ${VIDEO_ID}`);
    expect(report).toMatch(/^severity: 2 \(CRITICAL\)$/m);
    expect(report).toMatch(/^category: 3 \(MEDIA\)$/m);
    expect(report).toMatch(/^code: 3004 \(MP4_SIDX_WRONG_BOX_TYPE\)$/m);
    expect(report).toMatch(/^message: Shaka Error 3004$/m);
    expect(report).toContain("stack:");

    // Playback and SABR context.
    expect(report).toContain("## playback");
    expect(report).toMatch(/^state: error$/m);
    expect(report).toMatch(/^sabr\.streamingUrl: (?:set|missing|unknown)$/m);
    expect(report).toMatch(/^sabr\.poToken: (?:present|missing|unknown)$/m);
    expect(report).toContain("## recent events");

    // The synthetic error embeds a signed URL and token; neither may survive.
    expect(report).not.toContain("SECRET_SIGNATURE");
    expect(report).not.toContain("SECRET_N");
    expect(report).not.toMatch(/[?&](?:sig|n|expire)=/);

    // Same content as structured data on the window.
    const structured = await page.evaluate(() => (window as any).__yutooobPlaybackReport);
    if (commit) {
      expect(structured.build.commit).toMatch(new RegExp(`^${commit}(?:-dirty)?$`));
    } else {
      expect(typeof structured.build.commit).toBe("string");
    }
    expect(structured.error.code).toBe(3004);
    expect(structured.page.videoId).toBe(VIDEO_ID);

    // The block is logged once so it survives in devtools.
    await expect
      .poll(() => consoleErrors.some((text) => text.includes("# yutooob playback report v1")))
      .toBe(true);
    expect(consoleErrors.filter((text) => text.includes("# yutooob playback report v1"))).toHaveLength(
      1,
    );

    // The report is visible in the overlay…
    await page.getByTestId("playback-error-details").locator("summary").click();
    expect(await page.getByTestId("playback-error-report").textContent()).toBe(report);

    // …and the copy button puts the exact same block on the clipboard.
    const copyButton = page.getByTestId("copy-playback-error");
    await copyButton.click();
    await expect(copyButton).toContainText("Copied!");
    const copied = await page.evaluate(() => navigator.clipboard.readText());
    expect(copied).toBe(report);
  });
});
