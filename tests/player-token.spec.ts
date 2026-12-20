import { expect, test, type Page } from "@playwright/test";

async function openPlayer(page: Page, calls: string[]) {
  await page.route("**/src/pages/WatchPage.vue*", (route) =>
    route.fulfill({
      contentType: "text/javascript",
      body: "export default { render() { return null; } };",
    }),
  );

  await page.goto("/watch?v=9tuzzPnEqqM");
  await expect.poll(() => calls.length).toBe(1);
  return page.evaluateHandle(async () => {
    // Use the router's module URL, including Vite's hot-reload timestamp.
    const url = performance
      .getEntriesByType("resource")
      .find((entry) => new URL(entry.name).pathname === "/src/streaming/poToken.ts")!.name;
    const { getContentPoToken, rejectContentPoToken } = await import(url);
    const id = "9tuzzPnEqqM";
    return {
      first: getContentPoToken(id),
      get: () => getContentPoToken(id),
      reject: () => rejectContentPoToken(id),
    };
  });
}

test("the watch route starts one token request before loading the player", async ({ page }) => {
  const calls: string[] = [];
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/api/youtube/po-token/**", async (route) => {
    calls.push(new URL(route.request().url()).search);
    await gate;
    await route.fulfill({ json: { token: calls.length === 1 ? "first" : "fresh" } });
  });
  const player = await openPlayer(page, calls);
  release();
  const tokens = await player.evaluate(async ({ first, get, reject }) => {
    const initial = await first;
    const cached = await get();
    reject();
    return [initial, cached, await get()];
  });
  expect(tokens).toEqual(["first", "first", "fresh"]);
  expect(calls).toEqual(["", "?refresh=1"]);
});

test("audio and video rejected together share one token renewal", async ({ page }) => {
  const calls: string[] = [];
  await page.route("**/api/youtube/po-token/**", async (route) => {
    calls.push(new URL(route.request().url()).search);
    await new Promise((resolve) => setTimeout(resolve, 200));
    await route.fulfill({ json: { token: `token-${calls.length}` } });
  });
  const player = await openPlayer(page, calls);
  const tokens = await player.evaluate(async ({ first, get, reject }) => {
    await first;
    // What onPoTokenRejected does, once per stream.
    reject();
    const renewal = get();
    reject();
    return [await renewal, await get()];
  });
  expect(tokens).toEqual(["token-2", "token-2"]);
  expect(calls).toEqual(["", "?refresh=1"]);
});
