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

async function openWatch(page: Page, alwaysHold: boolean) {
  await page.route("**/api/youtube/video/**", (route) => route.fulfill({ json: null }));
  await page.route("**/api/youtube/po-token/**", (route) =>
    route.fulfill({ json: { token: "test" } }),
  );
  await page.route("**/src/composables/useInnertube.ts*", (route) =>
    route.fulfill({
      contentType: "text/javascript",
      body: `
        export async function getInnertube() {
          window.__sessions = (window.__sessions ?? 0) + 1;
          return {
            session: {},
            getBasicInfo: async () => {
              window.__infos = (window.__infos ?? 0) + 1;
              return {
                streaming_data: {
                  server_abr_streaming_url: "https://example.test/videoplayback",
                  adaptive_formats: [],
                },
                toDash: () => new Promise((resolve, reject) => {
                  window.pendingManifests ??= [];
                  window.pendingManifests.push({ resolve, reject });
                }),
              };
            },
          };
        }
        export function resetInnertube() {
          window.__resets = (window.__resets ?? 0) + 1;
        }
      `,
    }),
  );
  await page.route("**/src/streaming/ShakaPlayerAdapter.ts*", (route) =>
    route.fulfill({
      contentType: "text/javascript",
      body: `
        export class ShakaPlayerAdapter {
          setUrlRewriter() {}
          initialize() {
            window.__adapterInits = (window.__adapterInits ?? 0) + 1;
            const hold = window.__adapterInits === 1 || ${alwaysHold};
            if (hold && !this.onStartupHold?.({ backoffMs: 4000, reason: "context-update" })) {
              throw new Error("startup hold not retried");
            }
            if (hold) throw new Error("SABR startup hold");
          }
          registerRequestInterceptor() {}
          registerResponseInterceptor() {}
          getStats() { return {}; }
        }
      `,
    }),
  );

  await page.goto("/popular");
  await navigate(page, "/watch?v=J2aJlb-bmuM");
}

test("a SABR startup hold retries the load with a fresh Innertube session", async ({ page }) => {
  const warnings: string[] = [];
  page.on("console", (message) => {
    if (message.text().includes("SABR startup held")) warnings.push(message.text());
  });
  await openWatch(page, false);
  await page.waitForFunction(() => (window as any).pendingManifests?.length === 1);

  expect(
    await page.evaluate(() => ({
      sessions: (window as any).__sessions,
      infos: (window as any).__infos,
      resets: (window as any).__resets,
      inits: (window as any).__adapterInits,
    })),
  ).toEqual({ sessions: 2, infos: 2, resets: 1, inits: 2 });
  expect(warnings).toHaveLength(1);
  await expect(page.locator("#player-container video")).toHaveCount(1);
  await expect(page.getByTestId("player-error-overlay")).toHaveCount(0);
});

test("startup hold retries stop at the limit and report the failure", async ({ page }) => {
  await openWatch(page, true);
  await expect(page.getByTestId("player-error-overlay")).toContainText("startup hold not retried");

  expect(
    await page.evaluate(() => ({
      sessions: (window as any).__sessions,
      resets: (window as any).__resets,
      inits: (window as any).__adapterInits,
    })),
  ).toEqual({ sessions: 3, resets: 2, inits: 3 });
});
