import { test, expect } from "@playwright/test";

const API = "http://localhost:3001/api";
// The fixture provider started by playwright.config.ts.
const IDP = "http://localhost:9091";

test.describe("Auth (OIDC)", () => {
  test("me rejects unauthenticated requests", async ({ request }) => {
    const res = await request.get(`${API}/auth/me`);
    expect(res.status()).toBe(401);
  });

  test("login redirects to the identity provider with a PKCE authorization request", async ({
    request,
  }) => {
    const res = await request.get(`${API}/auth/login`, { maxRedirects: 0 });
    expect(res.status()).toBe(302);

    const location = res.headers()["location"];
    expect(location).toBeTruthy();
    const url = new URL(location);

    expect(url.origin).toBe(IDP);

    const params = url.searchParams;
    expect(params.get("response_type")).toBe("code");
    expect(params.get("client_id")).toBe("yutooob-dev");
    expect(params.get("code_challenge_method")).toBe("S256");
    expect(params.get("code_challenge")?.length).toBeGreaterThan(0);
    expect(params.get("state")?.length).toBeGreaterThan(0);
    expect(params.get("nonce")?.length).toBeGreaterThan(0);
    expect(params.get("redirect_uri")).toBe(
      "http://localhost:5173/api/auth/callback",
    );
    expect(params.get("scope")).toContain("openid");
    expect(params.get("scope")).toContain("groups");

    // A single-use, HttpOnly cookie carries state/nonce/verifier to the callback.
    const cookies = res.headers()["set-cookie"] ?? "";
    expect(cookies).toContain("yutooob_oidc=");
    expect(cookies.toLowerCase()).toContain("httponly");
  });

  test("callback rejects a missing login state", async ({ request }) => {
    const res = await request.get(`${API}/auth/callback?code=x&state=y`, {
      maxRedirects: 0,
    });
    expect(res.status()).toBe(400);
  });

  test("logout clears the session", async ({ request }) => {
    const res = await request.post(`${API}/auth/logout`);
    expect(res.status()).toBe(204);
  });

  test("signs in through the provider and exposes the session", async ({ page }) => {
    test.setTimeout(60_000);

    await page.goto("/");
    await page.getByRole("button", { name: "Sign in" }).click();

    // The fixture provider's login form: any password, fixture user as "login".
    await page.waitForURL(/localhost:9091\/interaction\//, { timeout: 20_000 });
    await page.fill('input[name="login"]', "alice");
    await page.fill('input[name="password"]', "not-a-real-password");
    await page.locator('button[type="submit"]').click();

    // The provider asks for consent; continue through it.
    const consent = page.getByRole("button", { name: "Continue" });
    await expect(consent).toBeVisible({ timeout: 20_000 });
    await consent.click();

    // Back in the SPA, the navbar shows the mirrored profile.
    await expect(
      page.getByRole("button", { name: "Account menu for Alice Anderson" }),
    ).toBeVisible({ timeout: 20_000 });

    const me = await page.evaluate(async () => {
      const res = await fetch("/api/auth/me");
      return { status: res.status, body: await res.json() };
    });

    expect(me.status).toBe(200);
    expect(me.body.user.username).toBe("alice");
    expect(me.body.user.groups).toContain("yutooob");
  });
});
