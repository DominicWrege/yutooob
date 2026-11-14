import { test, expect } from "@playwright/test";
import { TEST_CHANNEL as CHANNEL, callApi, signIn, unsubscribeAll } from "./helpers";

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

    const subscribed = await callApi(page, "/subscriptions", {
      method: "POST",
      body: CHANNEL,
    });
    expect(subscribed.status).toBe(201);
    expect(subscribed.body).toMatchObject({
      channelId: CHANNEL.channelId,
      channelName: CHANNEL.channelName,
    });

    const duplicate = await callApi(page, "/subscriptions", {
      method: "POST",
      body: CHANNEL,
    });
    expect(duplicate.status).toBe(409);

    const list = await callApi(page, "/subscriptions");
    expect(list.status).toBe(200);
    expect((list.body as any).channels).toHaveLength(1);
    expect((list.body as any).channels[0].channelId).toBe(CHANNEL.channelId);

    // The feed resolves the subscription through YouTube, so allow time.
    const feed = await callApi(page, "/subscriptions/feed");
    expect(feed.status).toBe(200);
    const items: any[] = (feed.body as any).items;
    expect(items.length).toBe(24);
    expect(items.every((item) => item.channel.id === CHANNEL.channelId)).toBe(true);

    // A channel has ~30 uploads, so the second page holds the rest.
    const cursor = encodeURIComponent((feed.body as any).continuation);
    const second = await callApi(page, `/subscriptions/feed?continuation=${cursor}`);
    expect(second.status).toBe(200);
    const nextItems: any[] = (second.body as any).items;
    expect(nextItems.length).toBeGreaterThan(0);

    const seen = new Set(items.map((item) => item.id));
    expect(nextItems.every((item) => !seen.has(item.id))).toBe(true);
    expect((second.body as any).continuation).toBeNull();

    const bogus = await callApi(page, "/subscriptions/feed?continuation=not-a-cursor");
    expect(bogus.status).toBe(400);

    const removed = await callApi(page, `/subscriptions/${CHANNEL.channelId}`, {
      method: "DELETE",
    });
    expect(removed.status).toBe(204);

    const after = await callApi(page, "/subscriptions");
    expect((after.body as any).channels).toHaveLength(0);

    const missing = await callApi(page, `/subscriptions/${CHANNEL.channelId}`, {
      method: "DELETE",
    });
    expect(missing.status).toBe(404);
  });
});
