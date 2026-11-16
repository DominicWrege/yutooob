import { expect, test } from "@playwright/test";
import { callApi, signIn } from "./helpers";

const API_BASE = "http://localhost:3001/api";

const DEFAULT_CATEGORIES = ["sponsor", "selfpromo", "interaction", "intro", "outro"];

test.describe("Settings API", () => {
  test("rejects unauthenticated requests", async ({ request }) => {
    expect((await request.get(`${API_BASE}/settings`)).status()).toBe(401);

    const put = await request.put(`${API_BASE}/settings`, {
      data: { sponsorBlock: { enabled: false } },
    });
    expect(put.status()).toBe(401);
  });

  test("stores sponsor block preferences for the account", async ({ page }) => {
    await signIn(page);

    const defaults = await callApi(page, "/settings");
    expect(defaults.status).toBe(200);
    expect((defaults.body as any).settings).toEqual({
      sponsorBlock: { enabled: true, categories: DEFAULT_CATEGORIES },
    });

    const saved = await callApi(page, "/settings", {
      method: "PUT",
      body: { sponsorBlock: { enabled: false, categories: ["intro", "sponsor", "sponsor"] } },
    });
    expect(saved.status).toBe(200);
    // Canonical order and deduplicated, whatever order the client sent.
    expect((saved.body as any).settings.sponsorBlock).toEqual({
      enabled: false,
      categories: ["sponsor", "intro"],
    });

    // The document lives in the database, not in the page: a reload still sees it.
    await page.reload();
    const reread = await callApi(page, "/settings");
    expect((reread.body as any).settings.sponsorBlock).toEqual({
      enabled: false,
      categories: ["sponsor", "intro"],
    });
  });

  test("rejects categories outside the supported set", async ({ page }) => {
    await signIn(page);

    const invalid = await callApi(page, "/settings", {
      method: "PUT",
      body: { sponsorBlock: { categories: ["merch"] } },
    });
    expect(invalid.status).toBe(400);
  });

  test("an empty body restores the defaults", async ({ page }) => {
    await signIn(page);

    const restored = await callApi(page, "/settings", { method: "PUT", body: {} });
    expect(restored.status).toBe(200);
    // Also leaves the account at defaults for the rest of the suite.
    expect((restored.body as any).settings.sponsorBlock).toEqual({
      enabled: true,
      categories: DEFAULT_CATEGORIES,
    });
  });
});
