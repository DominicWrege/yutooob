import { expect, test } from "@playwright/test";
import { callApi, signIn, signInAs } from "./helpers";

const API_BASE = "http://localhost:3001/api";
const VIDEO = "J2aJlb-bmuM";

test.describe("Watch history", () => {
  test("rejects unauthenticated requests", async ({ request }) => {
    expect((await request.get(`${API_BASE}/history`)).status()).toBe(401);
  });

  test("deduplicates a video and keeps each account's history separate", async ({
    page,
    context,
  }) => {
    test.setTimeout(120_000);
    await signIn(page);

    const first = await callApi(page, `/youtube/video/${VIDEO}?t=${Date.now()}`);
    expect(first.status).toBe(200);

    const history = await callApi(page, "/history");
    expect(history.status).toBe(200);
    const initial = (history.body as any).items.filter((item: any) => item.id === VIDEO);
    expect(initial).toHaveLength(1);
    expect(initial[0].title).toBeTruthy();
    expect(Date.parse(initial[0].watchedAt)).toBeGreaterThan(0);

    // Watching it again updates the same row instead of adding a second one.
    await page.waitForTimeout(25);
    const second = await callApi(page, `/youtube/video/${VIDEO}?t=${Date.now()}`);
    expect(second.status).toBe(200);

    const later = await callApi(page, "/history");
    expect(later.status).toBe(200);
    const updated = (later.body as any).items.filter((item: any) => item.id === VIDEO);
    expect(updated).toHaveLength(1);
    expect(Date.parse(updated[0].watchedAt)).toBeGreaterThan(Date.parse(initial[0].watchedAt));

    // Signing in as another user must not expose Alice's history.
    await context.clearCookies();
    await signInAs(page, "bob", "Bob Brown");
    const bob = await callApi(page, "/history");
    expect(bob.status).toBe(200);
    expect((bob.body as any).items.some((item: any) => item.id === VIDEO)).toBe(false);
  });

  test("the History tab renders watched videos with their watched time", async ({ page }) => {
    const watchedAt = new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString();
    await page.route("**/api/history*", (route) =>
      route.fulfill({
        json: {
          items: [
            {
              id: VIDEO,
              title: "Previously watched",
              description: null,
              thumbnails: [],
              channel: { id: "UCTest", name: "Test channel", handle: null, thumbnails: [] },
              duration: 30,
              viewCount: 10,
              publishedAt: "2026-01-01T00:00:00.000Z",
              isLive: false,
              watchedAt,
            },
          ],
          continuation: null,
          estimatedResults: null,
        },
      }),
    );
    await signIn(page);

    await page.getByRole("link", { name: "History", exact: true }).click();
    await expect(page).toHaveURL(/\/history$/);
    await expect(page.getByRole("heading", { name: "History" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Previously watched" })).toBeVisible();
    await expect(page.getByText("Watched 2h ago")).toBeVisible();
  });

  test("shows an empty state when nothing has been watched", async ({ page }) => {
    await signIn(page);
    await page.route("**/api/history*", (route) =>
      route.fulfill({ json: { items: [], continuation: null, estimatedResults: null } }),
    );

    await page.goto("/history");

    await expect(page.locator('[data-slot="empty"]')).toBeVisible();
    await expect(page.getByText("No watch history yet")).toBeVisible();
    await expect(page.getByText("Videos you watch will appear here.")).toBeVisible();
  });
});
