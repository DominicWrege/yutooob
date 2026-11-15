import { test, expect } from "@playwright/test";

test.describe("Frontend UI", () => {
  test("homepage loads and shows trending videos", async ({ page }) => {
    await page.goto("/");
    await expect(page.locator("h1")).toContainText("Trending");

    // Wait for video cards to load
    const cards = page.locator("a[href^='/watch?v=']");
    await expect(cards.first()).toBeVisible({ timeout: 10_000 });
    const count = await cards.count();
    expect(count).toBeGreaterThan(0);
  });

  test("search navigates and shows results", async ({ page }) => {
    await page.goto("/");
    await page.fill('input[placeholder="Search"]', "never gonna give you up");
    await page.click('button[type="submit"]');

    await expect(page).toHaveURL(/\/search\?q=/);
    await expect(page.locator("h1")).toContainText("Results for");
  });

  test("search loads more results when scrolled", async ({ page }) => {
    test.setTimeout(60_000);
    await page.goto("/search?q=lofi");

    const cards = page.locator("a[href^='/watch?v=']");
    await expect(cards.first()).toBeVisible({ timeout: 20_000 });
    const initial = await cards.count();

    await page.mouse.wheel(0, 20_000);
    await expect.poll(() => cards.count(), { timeout: 30_000 }).toBeGreaterThan(initial);
  });

  test("channel page loads more videos when scrolled", async ({ page }) => {
    test.setTimeout(90_000);
    await page.goto("/channel/UCXuqSBlHAE6Xw-yeJA0Tunw");

    const cards = page.locator("a[href^='/watch?v=']");
    await expect(cards.first()).toBeVisible({ timeout: 30_000 });
    const initial = await cards.count();

    await page.mouse.wheel(0, 30_000);
    await expect.poll(() => cards.count(), { timeout: 45_000 }).toBeGreaterThan(initial);
  });

  test("channel tabs switch to shorts and playlists", async ({ page }) => {
    test.setTimeout(120_000);
    await page.goto("/channel/UCXuqSBlHAE6Xw-yeJA0Tunw");

    const shortsTab = page.getByRole("tab", { name: "Shorts" });
    await expect(shortsTab).toBeVisible({ timeout: 30_000 });

    await shortsTab.click();
    await expect(shortsTab).toHaveAttribute("aria-selected", "true");
    await expect(page.locator("a[href^='/watch?v=']").first()).toBeVisible({ timeout: 30_000 });

    const playlistsTab = page.getByRole("tab", { name: "Playlists" });
    await playlistsTab.click();
    await expect(playlistsTab).toHaveAttribute("aria-selected", "true");
    await expect(page.locator("a[href^='/playlist/']").first()).toBeVisible({ timeout: 30_000 });
  });

  test("playlist page lists its videos", async ({ page }) => {
    test.setTimeout(120_000);
    await page.goto("/channel/UCXuqSBlHAE6Xw-yeJA0Tunw");
    await page.getByRole("tab", { name: "Playlists" }).click();

    const playlistLink = page.locator("a[href^='/playlist/']").first();
    await expect(playlistLink).toBeVisible({ timeout: 30_000 });
    await playlistLink.click();

    await expect(page).toHaveURL(/\/playlist\//);
    await expect(page.locator("h1")).toBeVisible({ timeout: 30_000 });
    await expect(page.locator("a[href^='/watch?v=']").first()).toBeVisible({ timeout: 30_000 });

    expect((await page.locator("h1").innerText()).length).toBeGreaterThan(0);
  });

  test("watch page loads video metadata", async ({ page }) => {
    await page.goto("/watch?v=dQw4w9WgXcQ");
    await expect(page.locator("#player-container")).toBeVisible({ timeout: 10_000 });
    await expect(page.locator("h1")).toBeVisible({ timeout: 10_000 });

    // Guard: "Player container not found" must never appear
    const errorText = await page.locator(".text-destructive").allTextContents();
    const containerError = errorText.find((t) => t.includes("Player container not found"));
    expect(containerError).toBeFalsy();
  });

  test("watch page shows the description and comments", async ({ page }) => {
    test.setTimeout(90_000);
    await page.goto("/watch?v=J2aJlb-bmuM");

    const description = page.getByTestId("video-description");
    await expect(description).toBeVisible({ timeout: 20_000 });
    expect((await description.innerText()).trim().length).toBeGreaterThan(0);

    const comments = page.getByTestId("comments");
    await expect(comments.getByRole("heading", { name: /Comments/ })).toBeVisible();
    const items = comments.getByRole("listitem");
    await expect(items.first()).toBeVisible({ timeout: 20_000 });

    const initial = await items.count();
    expect(initial).toBeGreaterThan(0);

    await comments.getByRole("button", { name: "Load more comments" }).click();
    await expect.poll(() => items.count(), { timeout: 30_000 }).toBeGreaterThan(initial);
  });

  test("watch page can switch comment sorting", async ({ page }) => {
    test.setTimeout(90_000);
    await page.goto("/watch?v=J2aJlb-bmuM");

    const comments = page.getByTestId("comments");
    await expect(comments.getByRole("listitem").first()).toBeVisible({ timeout: 20_000 });
    const firstBefore = await comments.getByRole("listitem").first().innerText();

    await comments.getByRole("button", { name: "Newest" }).click();

    // Re-sorting refetches the first page; the top comment changes.
    await expect
      .poll(() => comments.getByRole("listitem").first().innerText(), { timeout: 30_000 })
      .not.toBe(firstBefore);
    await expect(comments.getByRole("button", { name: "Newest" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  });

  test("watch page expands a long description and links its URLs", async ({ page }) => {
    test.setTimeout(60_000);
    // This video's description is several paragraphs with links in it.
    await page.goto("/watch?v=dQw4w9WgXcQ");

    const description = page.getByTestId("video-description");
    await expect(description).toBeVisible({ timeout: 20_000 });

    // URLs become anchors rather than plain text, and never HTML.
    const links = description.getByRole("link");
    expect(await links.count()).toBeGreaterThan(0);
    expect(await links.first().getAttribute("href")).toMatch(/^https?:\/\//);

    await description.getByRole("button", { name: "Show more" }).click();
    await expect(description.getByRole("button", { name: "Show less" })).toBeVisible();
  });

  test("mobile navigation opens from the sidebar toggle", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/");

    const subscriptions = page.getByRole("link", { name: "Subscriptions" });
    // Closed drawer is translated off-screen rather than unmounted.
    await expect(subscriptions).not.toBeInViewport();

    await page.getByRole("button", { name: "Toggle navigation" }).click();
    await expect(subscriptions).toBeInViewport();

    await subscriptions.click();
    await expect(page).toHaveURL(/\/subscriptions/);
    // Navigating closes the drawer instead of leaving it over the page.
    await expect(subscriptions).not.toBeInViewport();
  });

  test("theme toggle flips and survives a reload", async ({ page }) => {
    const isDark = () => page.evaluate(() => document.documentElement.classList.contains("dark"));

    await page.goto("/");
    const before = await isDark();

    await page.getByRole("button", { name: /Switch to (dark|light) theme/ }).click();
    expect(await isDark()).toBe(!before);

    await page.reload();
    expect(await isDark()).toBe(!before);
  });

  test("navbar logo navigates home", async ({ page }) => {
    await page.goto("/search?q=test");
    await page.click("text=Yutooob");
    await expect(page).toHaveURL("/");
  });
});
