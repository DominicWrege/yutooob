import { test, expect, type Page } from "@playwright/test";

const CHANNEL = {
  channelId: "UCXuqSBlHAE6Xw-yeJA0Tunw", // Linus Tech Tips
  channelName: "Linus Tech Tips",
  channelThumbnail:
    "https://yt3.googleusercontent.com/gnvYLhXy8FAlPXZ2RTrkrgj-5kyt0vdE2FUGVOiKGdEZIa-wN5A-7nwZBlWJLzUMmoh1NWAU=s160-c-k-c0x00ffffff-no-rj",
};

type Json = Record<string, any> | any[] | null;

/** Call the API from the page so the session cookie travels with the request. */
async function callApi(
  page: Page,
  path: string,
  init?: { method?: string; body?: unknown },
): Promise<{ status: number; body: Json }> {
  return page.evaluate(
    async ({ path, method, body }) => {
      const res = await fetch(`/api${path}`, {
        method,
        headers: body ? { "content-type": "application/json" } : undefined,
        body: body ? JSON.stringify(body) : undefined,
      });
      const text = await res.text();
      return { status: res.status, body: text ? JSON.parse(text) : null };
    },
    { path, method: init?.method ?? "GET", body: init?.body },
  );
}

/** Sign in through the fixture provider started by playwright.config.ts. */
async function signIn(page: Page): Promise<void> {
  await page.goto("/");
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL(/localhost:9091\/interaction\//, { timeout: 20_000 });
  await page.fill('input[name="login"]', "alice");
  await page.fill('input[name="password"]', "not-a-real-password");
  await page.locator('button[type="submit"]').click();

  const consent = page.getByRole("button", { name: "Continue" });
  await expect(consent).toBeVisible({ timeout: 20_000 });
  await consent.click();

  await expect(page.getByText("Alice Anderson")).toBeVisible({ timeout: 20_000 });
}

/** The test database persists between runs, so start from a known state. */
async function unsubscribeAll(page: Page): Promise<void> {
  const { body } = await callApi(page, "/subscriptions");
  const channels: { channelId: string }[] = (body as any)?.channels ?? [];
  for (const channel of channels) {
    await callApi(page, `/subscriptions/${channel.channelId}`, { method: "DELETE" });
  }
}

test.describe("Subscriptions", () => {
  test("rejects unauthenticated requests", async ({ request }) => {
    const res = await request.get("http://localhost:3001/api/subscriptions");
    expect(res.status()).toBe(401);
  });

  test("requires a channel id to subscribe", async ({ page }) => {
    await signIn(page);
    const res = await callApi(page, "/subscriptions", {
      method: "POST",
      body: { channelName: "No id here" },
    });
    expect(res.status).toBe(400);
  });

  test("subscribes, lists, feeds and unsubscribes", async ({ page }) => {
    test.setTimeout(90_000);
    await signIn(page);
    await unsubscribeAll(page);

    const subscribed = await callApi(page, "/subscriptions", { method: "POST", body: CHANNEL });
    expect(subscribed.status).toBe(201);
    expect(subscribed.body).toMatchObject({ channelId: CHANNEL.channelId, channelName: CHANNEL.channelName });

    const duplicate = await callApi(page, "/subscriptions", { method: "POST", body: CHANNEL });
    expect(duplicate.status).toBe(409);

    const list = await callApi(page, "/subscriptions");
    expect(list.status).toBe(200);
    expect((list.body as any).channels).toHaveLength(1);
    expect((list.body as any).channels[0].channelId).toBe(CHANNEL.channelId);

    // The feed resolves the subscription through YouTube, so allow time.
    const feed = await callApi(page, "/subscriptions/feed");
    expect(feed.status).toBe(200);
    const items: any[] = (feed.body as any).items;
    expect(items.length).toBeGreaterThan(0);
    expect(items.every((item) => item.channel.id === CHANNEL.channelId)).toBe(true);

    const removed = await callApi(page, `/subscriptions/${CHANNEL.channelId}`, { method: "DELETE" });
    expect(removed.status).toBe(204);

    const after = await callApi(page, "/subscriptions");
    expect((after.body as any).channels).toHaveLength(0);

    const missing = await callApi(page, `/subscriptions/${CHANNEL.channelId}`, {
      method: "DELETE",
    });
    expect(missing.status).toBe(404);
  });
});
