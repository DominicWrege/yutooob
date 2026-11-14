import { test, expect } from "@playwright/test";

const API = "http://localhost:3001/api";

test.describe("Auth (Authelia OIDC)", () => {
  test("me rejects unauthenticated requests", async ({ request }) => {
    const res = await request.get(`${API}/auth/me`);
    expect(res.status()).toBe(401);
  });

  test("login redirects to Authelia with a PKCE authorization request", async ({
    request,
  }) => {
    const res = await request.get(`${API}/auth/login`, { maxRedirects: 0 });
    expect(res.status()).toBe(302);

    const location = res.headers()["location"];
    expect(location).toBeTruthy();
    const url = new URL(location);

    // The exact host comes from OIDC_ISSUER; assert the Authelia OIDC shape.
    expect(url.pathname).toContain("/oidc/authorization");

    const params = url.searchParams;
    expect(params.get("response_type")).toBe("code");
    expect(params.get("client_id")).toBeTruthy();
    expect(params.get("code_challenge_method")).toBe("S256");
    expect(params.get("code_challenge")?.length).toBeGreaterThan(0);
    expect(params.get("state")?.length).toBeGreaterThan(0);
    expect(params.get("nonce")?.length).toBeGreaterThan(0);
    expect(params.get("redirect_uri")).toContain("/api/auth/callback");
    expect(params.get("scope")).toContain("openid");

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
});
