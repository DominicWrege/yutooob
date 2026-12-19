import { expect, test } from "@playwright/test";

test("the player endpoint never returns the backend session", async ({ request }) => {
  const response = await request.get("/api/youtube/player/innertube_session_data");
  expect(response.status()).toBe(204);
  expect(await response.body()).toHaveLength(0);
});

test("a cold browser can reuse a parsed player and falls back on a cache miss", async ({
  page,
}) => {
  const id = "abcd1234";
  let cached: Buffer | undefined;
  let lookups = 0;
  let downloads = 0;
  await page.route("**/api/proxy/youtubei/v1/config?*", (route) => route.fulfill({ json: {} }));
  await page.route("**/api/proxy/iframe_api?*", (route) =>
    route.fulfill({ body: `player\\/${id}\\/` }),
  );
  await page.route("**/api/proxy/s/player/**/base.js?*", (route) => {
    downloads++;
    return route.fulfill({ body: "var player = {};" });
  });
  await page.route("**/api/youtube/player/**", (route) => {
    expect(new URL(route.request().url()).pathname).toBe(`/api/youtube/player/${id}`);
    lookups++;
    return cached
      ? route.fulfill({ contentType: "application/octet-stream", body: cached })
      : route.fulfill({ status: 204 });
  });

  async function loadSession(clearPlayer = false) {
    await page.goto("/popular");
    return page.evaluate(async (clear) => {
      const modulePath = "/src/composables/useInnertube.ts";
      const { getInnertube } = await import(modulePath);
      const { player, cache } = (await getInnertube()).session;
      const data = await cache.get(player.player_id);
      if (clear) await cache.remove(player.player_id);
      return Array.from(new Uint8Array(data));
    }, clearPlayer);
  }

  // Let YouTube.js generate its own versioned cache entry from the fixture.
  cached = Buffer.from(await loadSession(true));
  expect(cached.length).toBeGreaterThan(0);
  expect([lookups, downloads]).toEqual([1, 1]);
  await loadSession();
  expect([lookups, downloads]).toEqual([2, 1]);
  await loadSession();
  expect([lookups, downloads]).toEqual([2, 1]);
});
