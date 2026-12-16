import { expect, test } from "@playwright/test";

test.describe("About page", () => {
  test("clicking outside or re-clicking About returns to the previous page", async ({ page }) => {
    await page.goto("/search?q=test");

    await page.getByRole("link", { name: "About Yutooob" }).click();
    await expect(page).toHaveURL(/\/about$/);
    await expect(page.getByRole("dialog", { name: "About Yutooob" })).toBeVisible();
    // The previous page stays mounted underneath the overlay.
    await expect(page.locator('a[href^="/watch?v="]').first()).toBeVisible({
      timeout: 20_000,
    });

    // Click the page margin, outside the About content.
    await page.mouse.click(10, 300);
    await expect(page).toHaveURL(/\/search\?q=test$/);

    // Opening it again and clicking the info icon closes it too.
    await page.getByRole("link", { name: "About Yutooob" }).click();
    await expect(page).toHaveURL(/\/about$/);
    await page.getByRole("link", { name: "About Yutooob" }).click();
    await expect(page).toHaveURL(/\/search\?q=test$/);

    // The close button in its corner as well.
    await page.getByRole("link", { name: "About Yutooob" }).click();
    await expect(page).toHaveURL(/\/about$/);
    await page
      .getByRole("dialog", { name: "About Yutooob" })
      .getByRole("button", { name: "Close" })
      .click();
    await expect(page).toHaveURL(/\/search\?q=test$/);
  });
});
