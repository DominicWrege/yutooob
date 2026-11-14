import { test, expect } from "@playwright/test";

// Served by the backend itself, same-origin with the SPA via the Vite /api proxy.
const PROXY_BASE = "http://localhost:3001/api/proxy";

test.describe("Proxy", () => {
  test("returns 400 when __host is missing", async ({ request }) => {
    const res = await request.get(`${PROXY_BASE}/videoplayback`);
    expect(res.status()).toBe(400);
    expect(await res.text()).toContain("__host");
  });

  test("proxies request with __host parameter", async ({ request }) => {
    const res = await request.get(`${PROXY_BASE}/?__host=www.youtube.com`);
    expect(res.status()).toBe(200);
  });
});
