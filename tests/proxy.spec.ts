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

  // YouTube answers a browser user agent with ~17 KiB of response headers
  // (report-only CSP and connection-allowlist policies), just over the 16 KiB
  // cap undici applies. `fetch` threw UND_ERR_HEADERS_OVERFLOW, which surfaced
  // as a 502 on iframe_api and failed player creation with "Failed to get
  // player id". The proxy now makes the upstream request itself, with a limit
  // it chooses.
  test("forwards upstream headers larger than 16 KiB", async ({ request }) => {
    const res = await request.get(`${PROXY_BASE}/iframe_api?__host=www.youtube.com`, {
      headers: {
        "user-agent":
          "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/157.0.0.0 Safari/537.36",
      },
    });
    expect(res.status()).toBe(200);
    expect(await res.text()).toContain("scriptUrl");
  });
});
