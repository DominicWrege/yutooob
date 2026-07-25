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
