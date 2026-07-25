import { test, expect } from "@playwright/test";

const API_BASE = "http://localhost:3001/api";

test.describe("Proxy", () => {
  test("returns 400 when __host is missing", async ({ request }) => {
    const res = await request.get(`${API_BASE}/proxy/videoplayback`);
    expect(res.status()).toBe(400);
    expect(await res.json()).toEqual({ error: "Missing __host query parameter" });
  });

  test("proxies request with __host parameter", async ({ request }) => {
    const res = await request.get(`${API_BASE}/proxy/?__host=www.youtube.com`);
    expect(res.status()).toBe(200);
  });
});
