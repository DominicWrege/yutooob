import { test, expect } from "@playwright/test";
import { signIn } from "./helpers";

const API_BASE = "http://localhost:3001/api";

test.describe("Instance popularity", () => {
  test("anonymous landing shows the popular overview", async ({ page }) => {
    await page.route("**/api/popular", (route) =>
      route.fulfill({
        json: {
          items: [
            {
              id: "dQw4w9WgXcQ",
              title: "Watched on this instance",
              description: null,
              thumbnails: [],
              channel: {
                id: "UCuAXFkgsw1L7xaCfnd5JJOw",
                name: "Rick Astley",
                handle: null,
                thumbnails: [],
              },
              duration: 213,
              viewCount: 1800000000,
              publishedAt: null,
              isLive: false,
              instanceViews: 7,
            },
          ],
        },
      }),
    );

    await page.goto("/");
    await expect(page).toHaveURL(/\/popular$/);
    await expect(page.getByRole("heading", { name: "Popular on this instance" })).toBeVisible();
    await expect(page.getByText("Watched on this instance")).toBeVisible();
    await expect(
      page.locator('img[src="https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg"]'),
    ).toBeVisible();
    await expect(page.getByText("7 views on this instance")).toBeVisible();
  });

  test("the navbar shows Popular only signed out and History only signed in", async ({
    page,
  }) => {
    test.setTimeout(60_000);
    await page.goto("/popular");
    await expect(page.getByRole("link", { name: "Popular", exact: true })).toBeVisible();
    await expect(page.getByRole("link", { name: "History", exact: true })).toHaveCount(0);

    await signIn(page);
    await expect(page.getByRole("link", { name: "History", exact: true })).toBeVisible();
    await expect(page.getByRole("link", { name: "Popular", exact: true })).toHaveCount(0);
  });

  test("watching a video records it in the popular overview", async ({ request }) => {
    const video = await request.get(`${API_BASE}/youtube/video/dQw4w9WgXcQ`);
    expect(video.status()).toBe(200);

    const res = await request.get(`${API_BASE}/popular`);
    expect(res.status()).toBe(200);
    const body = await res.json();
    const item = body.items.find((entry: any) => entry.id === "dQw4w9WgXcQ");
    expect(item).toBeTruthy();
    expect(item.instanceViews).toBeGreaterThan(0);
    expect(item.thumbnails.length).toBeGreaterThan(0);
  });
});
