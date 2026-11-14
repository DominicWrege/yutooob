import { test, expect } from "@playwright/test";

const API_BASE = "http://localhost:3001/api";

test.describe("API endpoints", () => {
  test("health check returns ok", async ({ request }) => {
    const res = await request.get(`${API_BASE}/health`);
    expect(res.status()).toBe(200);
    expect(await res.json()).toEqual({ status: "ok" });
  });

  test("search returns results", async ({ request }) => {
    const res = await request.get(`${API_BASE}/youtube/search?q=never+gonna+give+you+up`);
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body).toHaveProperty("items");
    expect(body).toHaveProperty("estimatedResults");
    expect(Array.isArray(body.items)).toBe(true);
    expect(body.items.length).toBeGreaterThan(0);
  });

  test("search pages through a continuation", async ({ request }) => {
    const first = await request.get(`${API_BASE}/youtube/search?q=lofi`);
    const page = await first.json();
    expect(typeof page.continuation).toBe("string");

    const second = await request.get(
      `${API_BASE}/youtube/search?q=lofi&continuation=${encodeURIComponent(page.continuation)}`,
    );
    expect(second.status()).toBe(200);
    const next = await second.json();
    expect(next.items.length).toBeGreaterThan(0);

    const seen = new Set(page.items.map((item: any) => item.id));
    expect(next.items.some((item: any) => !seen.has(item.id))).toBe(true);
  });

  test("search rejects an unknown cursor", async ({ request }) => {
    const res = await request.get(`${API_BASE}/youtube/search?q=lofi&continuation=not-a-cursor`);
    expect(res.status()).toBe(410);
  });

  test("search rejects empty query", async ({ request }) => {
    const res = await request.get(`${API_BASE}/youtube/search?q=`);
    expect(res.status()).toBe(400);
  });

  test("video info returns details", async ({ request }) => {
    const res = await request.get(`${API_BASE}/youtube/video/J2aJlb-bmuM`);
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body).toHaveProperty("id", "J2aJlb-bmuM");
    expect(body).toHaveProperty("title");
    expect(body).toHaveProperty("channel");
    expect(body).toHaveProperty("duration");
    expect(body.title.length).toBeGreaterThan(0);
  });

  test("channel metadata parses counts", async ({ request }) => {
    const res = await request.get(`${API_BASE}/youtube/channel/UCXuqSBlHAE6Xw-yeJA0Tunw`);
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body).toHaveProperty("id", "UCXuqSBlHAE6Xw-yeJA0Tunw");
    expect(body.name.length).toBeGreaterThan(0);
    // Counts are scraped from display text, so a layout change shows up here.
    expect(body.subscriberCount).toBeGreaterThan(0);
    expect(body.videoCount).toBeGreaterThan(0);
  });

  test("channel videos return playable entries", async ({ request }) => {
    const res = await request.get(`${API_BASE}/youtube/channel/UCXuqSBlHAE6Xw-yeJA0Tunw/videos`);
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body.items.length).toBeGreaterThan(0);
    const [first] = body.items;
    expect(first.id).toMatch(/^[\w-]{11}$/);
    expect(first.duration).toBeGreaterThan(0);
    expect(first.channel).toHaveProperty("id", "UCXuqSBlHAE6Xw-yeJA0Tunw");
  });

  test("video info rejects a malformed id", async ({ request }) => {
    const res = await request.get(`${API_BASE}/youtube/video/short`);
    expect(res.status()).toBe(400);
  });

  test("channel videos page through a continuation", async ({ request }) => {
    const first = await request.get(`${API_BASE}/youtube/channel/UCXuqSBlHAE6Xw-yeJA0Tunw/videos`);
    const page = await first.json();
    expect(typeof page.continuation).toBe("string");

    const second = await request.get(
      `${API_BASE}/youtube/channel/UCXuqSBlHAE6Xw-yeJA0Tunw/videos?continuation=${encodeURIComponent(page.continuation)}`,
    );
    expect(second.status()).toBe(200);
    const next = await second.json();
    expect(next.items.length).toBeGreaterThan(0);

    const seen = new Set(page.items.map((item: any) => item.id));
    expect(next.items.every((item: any) => !seen.has(item.id))).toBe(true);
    // Continuation pages keep the channel context supplied by the cursor.
    expect(next.items[0].channel.id).toBe("UCXuqSBlHAE6Xw-yeJA0Tunw");
  });

  test("channel videos reject an unknown cursor", async ({ request }) => {
    const res = await request.get(
      `${API_BASE}/youtube/channel/UCXuqSBlHAE6Xw-yeJA0Tunw/videos?continuation=nope`,
    );
    expect(res.status()).toBe(410);
  });

  test("video info returns 404 for invalid id", async ({ request }) => {
    const res = await request.get(`${API_BASE}/youtube/video/zzzzzzzzzzz`);
    expect(res.status()).toBe(404);
  });

  test("streaming config returns SABR data", async ({ request }) => {
    const res = await request.get(`${API_BASE}/youtube/streaming/J2aJlb-bmuM`);
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body).toHaveProperty("serverAbrUrl");
    expect(body).toHaveProperty("ustreamerConfig");
    expect(body).toHaveProperty("clientInfo");
    expect(body.serverAbrUrl.length).toBeGreaterThan(0);
  });

  test.skip("manifest endpoint returns DASH XML", async ({ request }) => {
    const res = await request.get(`${API_BASE}/youtube/manifest/J2aJlb-bmuM.mpd`);
    expect(res.status()).toBe(200);
    const body = await res.text();
    expect(body).toContain("<MPD");
  });
});
