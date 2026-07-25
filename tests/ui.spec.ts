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

  test("watch page loads video metadata", async ({ page }) => {
    await page.goto("/watch?v=dQw4w9WgXcQ");
    await expect(page.locator("#player-container")).toBeVisible({ timeout: 10_000 });
    await expect(page.locator("h1")).toBeVisible({ timeout: 10_000 });

    // Guard: "Player container not found" must never appear
    const errorText = await page.locator(".text-destructive").allTextContents();
    const containerError = errorText.find((t) => t.includes("Player container not found"));
    expect(containerError).toBeFalsy();
  });

  test("navbar logo navigates home", async ({ page }) => {
    await page.goto("/search?q=test");
    await page.click("text=Yutooob");
    await expect(page).toHaveURL("/");
  });
});
