import { expect, test } from "@playwright/test";

test("hovering video cards prepares one session without loading a video", async ({ page }) => {
  const ids = ["9tuzzPnEqqM", "dQw4w9WgXcQ"];
  const requests: string[] = [];
  await page.route("https://i.ytimg.com/**", (route) => route.abort());
  await page.route("**/api/popular", (route) =>
    route.fulfill({
      json: {
        items: ids.map((id) => ({
          id,
          title: id,
          channel: { id: "", name: "Test channel" },
          thumbnails: [],
        })),
      },
    }),
  );
  await page.route("**/api/youtube/**", (route) => {
    requests.push(new URL(route.request().url()).pathname);
    return route.fulfill({ json: { token: "test" } });
  });
  await page.route("**/src/composables/useInnertube.ts*", (route) =>
    route.fulfill({
      contentType: "text/javascript",
      body: `
        let session;
        export function getInnertube() {
          return session ??= fetch("/test/session").then(() => ({
            session: {},
            getBasicInfo(id) { return fetch("/test/info/" + id).then(() => ({})); },
          }));
        }
        export function resetInnertube() { session = undefined; }
      `,
    }),
  );
  await page.route("**/test/**", (route) => {
    requests.push(new URL(route.request().url()).pathname);
    return route.fulfill({ json: {} });
  });

  await page.goto("/popular");
  const links = page.locator("article > a");
  await links.first().hover();
  await expect.poll(() => requests).toEqual(["/test/session"]);
  await links.last().hover();
  await links.last().focus();
  expect(requests).toEqual(["/test/session"]);
  await expect(page.locator("video")).toHaveCount(0);
  await links.last().click();
  await expect.poll(() => requests).toContain("/test/info/" + ids[1]);
  expect(requests.filter((path) => path === "/test/session")).toHaveLength(1);
  expect(requests.some((path) => path.includes(ids[0]))).toBe(false);
  expect(requests).toContain("/api/youtube/po-token/" + ids[1]);
});
