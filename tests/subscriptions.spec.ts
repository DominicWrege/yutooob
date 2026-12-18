import { test, expect } from "@playwright/test";
import { TEST_CHANNEL as CHANNEL, callApi, callApiText, signIn, unsubscribeAll } from "./helpers";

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

  test("refreshes a stored channel avatar from the channel endpoint", async ({ page }) => {
    test.setTimeout(120_000);
    await signIn(page);
    await unsubscribeAll(page);

    const subscribed = await callApi(page, "/subscriptions", {
      method: "POST",
      body: {
        channelId: CHANNEL.channelId,
        channelName: CHANNEL.channelName,
        channelThumbnail: null,
      },
    });
    expect(subscribed.status).toBe(201);

    const before = await callApi(page, "/subscriptions");
    expect((before.body as any).channels[0].channelThumbnail).toBeNull();

    const channel = await callApi(page, `/youtube/channel/${CHANNEL.channelId}`);
    expect(channel.status).toBe(200);
    expect((channel.body as any).thumbnails.length).toBeGreaterThan(0);

    const after = await callApi(page, "/subscriptions");
    expect((after.body as any).channels[0].channelThumbnail).toBeTruthy();

    await unsubscribeAll(page);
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
    expect(items.length).toBeGreaterThan(0);
    expect(items.length).toBeLessThanOrEqual(24);
    expect(items.every((item) => item.channel.id === CHANNEL.channelId)).toBe(true);

    // The second load is served from the per-channel cache; same ordering.
    const again = await callApi(page, "/subscriptions/feed");
    expect(again.status).toBe(200);
    expect((again.body as any).items.map((item: any) => item.id)).toEqual(
      items.map((item) => item.id),
    );

    // A channel normally has more than one page of uploads, but YouTube can
    // return a shorter feed depending on the channel's current uploads.
    if ((feed.body as any).continuation) {
      const cursor = encodeURIComponent((feed.body as any).continuation);
      const second = await callApi(page, `/subscriptions/feed?continuation=${cursor}`);
      expect(second.status()).toBe(200);
      const nextItems: any[] = (second.body as any).items;
      expect(nextItems.length).toBeGreaterThan(0);

      const seen = new Set(items.map((item) => item.id));
      expect(nextItems.every((item) => !seen.has(item.id))).toBe(true);
      expect((second.body as any).continuation).toBeNull();
    }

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
  test("exports subscriptions as OPML", async ({ page }) => {
    test.setTimeout(60_000);
    await signIn(page);
    await unsubscribeAll(page);
    await callApi(page, "/subscriptions", { method: "POST", body: CHANNEL });

    const exported = await callApiText(page, "/subscriptions/opml");
    expect(exported.status).toBe(200);
    expect(exported.contentType).toContain("text/x-opml");
    expect(exported.disposition).toContain("yutooob-subscriptions.opml");
    expect(exported.text).toContain('<opml version="2.0">');
    // YouTube's own feed URL shape, so other readers can import the file.
    expect(exported.text).toContain(
      `xmlUrl="https://www.youtube.com/feeds/videos.xml?channel_id=${CHANNEL.channelId}"`,
    );
    expect(exported.text).toContain('title="Linus Tech Tips"');

    // The document is importable back into the app (and elsewhere).
    await callApi(page, `/subscriptions/${CHANNEL.channelId}`, { method: "DELETE" });
    const reimported = await callApiText(page, "/subscriptions/opml", {
      method: "POST",
      body: exported.text,
      contentType: "text/x-opml",
    });
    expect(reimported.status).toBe(200);
    expect(JSON.parse(reimported.text)).toMatchObject({ imported: 1, skipped: 0 });

    await unsubscribeAll(page);
  });

  test("imports YouTube channels from an OPML document", async ({ page }) => {
    test.setTimeout(90_000);
    await signIn(page);
    await unsubscribeAll(page);

    // 22 characters after "UC", like every YouTube channel id.
    const SECOND = "UCabcdefghijklmnopqrstuv";
    const opml = `<?xml version="1.0" encoding="UTF-8"?>
<opml version="2.0">
  <head><title>Subscriptions</title></head>
  <body>
    <outline text="Subscriptions" title="Subscriptions">
      <outline text="Linus Tech Tips" title="Linus Tech Tips" type="rss" xmlUrl="https://www.youtube.com/feeds/videos.xml?channel_id=${CHANNEL.channelId}" />
      <outline text="A second channel" type="rss" xmlUrl="https://www.youtube.com/channel/${SECOND}" />
      <outline text="Duplicate of Linus" type="rss" xmlUrl="https://www.youtube.com/feeds/videos.xml?channel_id=${CHANNEL.channelId}" />
      <outline text="Some podcast" type="rss" xmlUrl="https://example.com/feed.xml" />
      <outline text="A folder without a feed" />
    </outline>
  </body>
</opml>`;

    const first = await callApiText(page, "/subscriptions/opml", {
      method: "POST",
      body: opml,
      contentType: "text/x-opml",
    });
    expect(first.status).toBe(200);
    expect(JSON.parse(first.text)).toEqual({ imported: 2, skipped: 0, invalid: 1, total: 2 });

    const list = await callApi(page, "/subscriptions");
    const channels: any[] = (list.body as any).channels;
    expect(channels).toHaveLength(2);
    const names = new Map(channels.map((channel) => [channel.channelId, channel.channelName]));
    expect(names.get(CHANNEL.channelId)).toBe("Linus Tech Tips");
    expect(names.get(SECOND)).toBe("A second channel");

    // Re-importing the same document changes nothing.
    const second = await callApiText(page, "/subscriptions/opml", {
      method: "POST",
      body: opml,
      contentType: "text/x-opml",
    });
    expect(second.status).toBe(200);
    expect(JSON.parse(second.text)).toEqual({ imported: 0, skipped: 2, invalid: 1, total: 2 });

    await unsubscribeAll(page);
    const after = await callApi(page, "/subscriptions");
    expect((after.body as any).channels).toHaveLength(0);
  });

  test("rejects documents that are not OPML", async ({ page }) => {
    await signIn(page);

    const truncated = await callApiText(page, "/subscriptions/opml", {
      method: "POST",
      body: "<opml><body><outline",
      contentType: "text/x-opml",
    });
    expect(truncated.status).toBe(400);

    const notOpml = await callApiText(page, "/subscriptions/opml", {
      method: "POST",
      body: "<html><body>hi</body></html>",
      contentType: "application/xml",
    });
    expect(notOpml.status).toBe(400);
  });

  test("rejects unauthenticated OPML requests", async ({ request }) => {
    const API_BASE = "http://localhost:3001/api";
    expect((await request.get(`${API_BASE}/subscriptions/opml`)).status()).toBe(401);
    expect(
      (
        await request.post(`${API_BASE}/subscriptions/opml`, {
          data: '<opml version="2.0"><body/></opml>',
          headers: { "content-type": "text/x-opml" },
        })
      ).status(),
    ).toBe(401);
  });
});
