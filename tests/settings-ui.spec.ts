import { expect, test } from "@playwright/test";
import { callApi, signIn } from "./helpers";

const SETTINGS_STORAGE_KEY = "yutooob.settings.v1";
const VIDEO_ID = "dQw4w9WgXcQ";

test.describe("Settings page", () => {
  test("the navbar reaches the settings page", async ({ page }) => {
    await page.goto("/search?q=test");
    await page.getByRole("link", { name: "Settings" }).click();

    await expect(page).toHaveURL(/\/settings$/);
    await expect(page.getByRole("dialog", { name: "Settings" })).toBeVisible();
    // The page it was opened from stays mounted underneath.
    await expect(page.locator('a[href^="/watch?v="]').first()).toBeVisible({
      timeout: 20_000,
    });
    await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();
  });

  test("clicking outside or re-clicking Settings returns to the previous page", async ({
    page,
  }) => {
    await page.goto("/about");
    await page.getByRole("link", { name: "Settings" }).click();
    await expect(page).toHaveURL(/\/settings$/);

    // Click the page margin, outside the settings controls.
    await page.mouse.click(10, 300);
    await expect(page).toHaveURL(/\/about$/);

    // Opening it again and clicking the settings icon closes it too.
    await page.getByRole("link", { name: "Settings" }).click();
    await expect(page).toHaveURL(/\/settings$/);
    await page.getByRole("link", { name: "Settings" }).click();
    await expect(page).toHaveURL(/\/about$/);

    // The close button in its corner as well.
    await page.getByRole("link", { name: "Settings" }).click();
    await expect(page).toHaveURL(/\/settings$/);
    await page
      .getByRole("dialog", { name: "Settings" })
      .getByRole("button", { name: "Close" })
      .click();
    await expect(page).toHaveURL(/\/about$/);
  });

  test("anonymous preferences live in this browser", async ({ page }) => {
    await page.goto("/settings");
    await expect(page.getByText("Saved in this browser", { exact: false })).toBeVisible();

    const intro = page.getByRole("checkbox", { name: /Intro/ });
    await expect(intro).toBeChecked();
    await intro.uncheck();

    const stored = await page.evaluate(
      (key) => JSON.parse(localStorage.getItem(key) ?? "null"),
      SETTINGS_STORAGE_KEY,
    );
    expect(stored.sponsorBlock.categories).not.toContain("intro");
    expect(stored.sponsorBlock.enabled).toBe(true);

    // A reload reads localStorage, not this tab's memory.
    await page.reload();
    await expect(page.getByRole("checkbox", { name: /Intro/ })).not.toBeChecked();
    await expect(page.getByRole("checkbox", { name: /^Sponsor/ })).toBeChecked();
  });

  test("Dominik is the default player style and Standard is now Text heavy", async ({ page }) => {
    await page.goto("/settings");

    const style = page.locator("#player-style");
    await expect(style).toHaveValue("dominik");
    await expect(style.locator("option")).toHaveText(["Dominik", "Text heavy"]);

    await style.selectOption("text-heavy");
    await expect
      .poll(() =>
        page.evaluate(
          (key) => JSON.parse(localStorage.getItem(key) ?? "null")?.player?.style,
          SETTINGS_STORAGE_KEY,
        ),
      )
      .toBe("text-heavy");
  });

  test("danmaku comments are off by default and can be enabled", async ({ page }) => {
    await page.goto("/settings");

    const danmaku = page.getByRole("checkbox", {
      name: "Show timestamped comments as danmaku",
    });
    await expect(danmaku).not.toBeChecked();
    await danmaku.check();

    await expect
      .poll(() =>
        page.evaluate(
          (key) => JSON.parse(localStorage.getItem(key) ?? "null")?.comments?.danmaku,
          SETTINGS_STORAGE_KEY,
        ),
      )
      .toBe(true);

    await page.reload();
    await expect(danmaku).toBeChecked();
  });

  test("a stored Standard style is read as Text heavy", async ({ page }) => {
    await page.addInitScript((key) => {
      localStorage.setItem(key, JSON.stringify({ player: { style: "standard" } }));
    }, SETTINGS_STORAGE_KEY);

    await page.goto("/settings");
    await expect(page.locator("#player-style")).toHaveValue("text-heavy");
  });

  test("the master switch turns the categories off", async ({ page }) => {
    await page.goto("/settings");

    const master = page.getByRole("checkbox", { name: "Skip SponsorBlock segments" });
    await expect(master).toBeChecked();

    await master.uncheck();
    await expect(
      page.getByText("Segments are not skipped at all while this is off."),
    ).toBeVisible();
    await expect(page.getByRole("checkbox", { name: /Intro/ })).toBeDisabled();

    const stored = await page.evaluate(
      (key) => JSON.parse(localStorage.getItem(key) ?? "null"),
      SETTINGS_STORAGE_KEY,
    );
    expect(stored.sponsorBlock.enabled).toBe(false);
  });

  test("signed-in preferences are stored on the account", async ({ page }) => {
    await signIn(page);
    await page.goto("/settings");
    await expect(page.getByText("Saved to your account", { exact: false })).toBeVisible();

    const outro = page.getByRole("checkbox", { name: /Outro/ });
    await expect(outro).toBeChecked();
    await outro.uncheck();

    await page.reload();
    await expect(page.getByRole("checkbox", { name: /Outro/ })).not.toBeChecked();

    const { body } = await callApi(page, "/settings");
    expect((body as any).settings.sponsorBlock.categories).not.toContain("outro");

    // Leave the account at the defaults for the rest of the suite.
    await callApi(page, "/settings", { method: "PUT", body: {} });
  });

  test("a category the viewer turned off is not skipped", async ({ page }) => {
    test.setTimeout(120_000);

    // Turn intros off through the real settings UI first…
    await page.goto("/settings");
    await page.getByRole("checkbox", { name: /Intro/ }).uncheck();

    // …then serve an intro covering the start of the video. If the preference
    // were ignored, playback would jump to 120s on the first progress event.
    await page.route("**/api/sponsorblock/*", (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          segments: [
            {
              uuid: "test-intro",
              category: "intro",
              start: 0,
              end: 120,
              votes: 5,
              locked: false,
            },
          ],
          fetchedAt: new Date().toISOString(),
          stale: false,
        }),
      }),
    );

    await page.goto(`/watch?v=${VIDEO_ID}`);
    await expect(page.locator("#player-container")).toBeVisible({ timeout: 30_000 });

    const video = page.locator("video").first();
    await expect(video).toBeAttached({ timeout: 30_000 });
    await video.evaluate((element: HTMLVideoElement) => element.play());

    await expect
      .poll(() => video.evaluate((element: HTMLVideoElement) => element.currentTime), {
        timeout: 25_000,
      })
      .toBeGreaterThan(0);

    await page.waitForTimeout(3_000);
    const currentTime = await video.evaluate((element: HTMLVideoElement) => element.currentTime);
    expect(currentTime).toBeLessThan(20);
    await expect(page.getByText(/^Skipped /)).toHaveCount(0);
  });
});
