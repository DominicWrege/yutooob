import { expect, test, type Page } from "@playwright/test";

async function navigate(page: Page, path: string) {
  await page.evaluate((url) => {
    history.pushState(
      { ...history.state, current: url, position: history.state.position + 1 },
      "",
      url,
    );
    dispatchEvent(new PopStateEvent("popstate", { state: history.state }));
  }, path);
}

test.beforeEach(async ({ page }) => {
  await page.route("**/api/youtube/video/**", (route) => route.fulfill({ json: null }));
  await page.route("**/api/youtube/po-token/**", (route) =>
    route.fulfill({ json: { token: "test" } }),
  );
  await page.route("**/src/composables/useInnertube.ts*", (route) =>
    route.fulfill({
      contentType: "text/javascript",
      body: `
        export async function getInnertube() {
          return {
            session: {},
            getBasicInfo: async () => ({
              streaming_data: {
                server_abr_streaming_url: "https://example.test/videoplayback",
                adaptive_formats: [],
              },
              toDash: () => new Promise((resolve, reject) => {
                window.pendingManifests ??= [];
                window.pendingManifests.push({ resolve, reject });
              }),
            }),
          };
        }
        export function resetInnertube() {}
      `,
    }),
  );

  await page.goto("/popular");
  await navigate(page, "/watch?v=J2aJlb-bmuM");
  await page.waitForFunction(() => (window as any).pendingManifests?.length === 1);
});

test("leaving during manifest generation releases the player and ignores the late result", async ({
  page,
}) => {
  const player = await page.evaluateHandle(() => window.__yutooobPlaybackDebug!);
  const video = await page.evaluateHandle(() => document.querySelector("video")!);
  expect(await player.evaluate((hook) => hook.context().hasPlayer)).toBe(true);

  await page.goBack();
  await expect(page.locator("#player-container")).toHaveCount(0);
  await page.evaluate(() => (window as any).pendingManifests[0].resolve("stale manifest"));
  expect(await player.evaluate((hook) => hook.context())).toEqual({
    videoId: null,
    hasPlayer: false,
  });
  await expect.poll(() => video.evaluate((el) => el.src)).toBe("");
  expect(await video.evaluate((el) => el.paused)).toBe(true);
  expect(await player.evaluate((hook) => hook.report())).toBeNull();
});

test("returning to the same video ignores a failure from the first load", async ({ page }) => {
  await navigate(page, "/watch?v=dQw4w9WgXcQ");
  await page.waitForFunction(() => (window as any).pendingManifests.length === 2);
  await navigate(page, "/watch?v=J2aJlb-bmuM");
  await page.waitForFunction(() => (window as any).pendingManifests.length === 3);
  await page.evaluate(() => (window as any).pendingManifests[0].reject(new Error("superseded")));
  expect(await page.evaluate(() => window.__yutooobPlaybackDebug?.report())).toBeNull();
  await expect(page.locator("#player-container video")).toHaveCount(1);

  await page.evaluate(() =>
    (window as any).pendingManifests[2].reject(new Error("current failure")),
  );
  await expect(page.getByTestId("player-error-overlay")).toContainText("current failure");
});

test("an overlay keeps the watch player attached", async ({ page }) => {
  const video = await page.evaluateHandle(() => document.querySelector("video")!);
  await page.getByRole("link", { name: "About Yutooob" }).click();
  await expect(page.getByRole("dialog", { name: "About Yutooob" })).toBeVisible();
  expect(await video.evaluate((el) => el.isConnected)).toBe(true);
  expect(await page.evaluate(() => window.__yutooobPlaybackDebug?.context())).toEqual({
    videoId: "J2aJlb-bmuM",
    hasPlayer: true,
  });
});
