import { expect, test } from "@playwright/test";

test.describe("Search autocomplete", () => {
  test.beforeEach(async ({ page }) => {
    await page.route("**/api/youtube/suggestions*", (route) => {
      const q = new URL(route.request().url()).searchParams.get("q");
      return route.fulfill({
        json: {
          suggestions: q === "lofi" ? ["lofi hip hop", "lofi beats"] : [],
        },
      });
    });
    await page.route("**/api/youtube/search**", (route) =>
      route.fulfill({ json: { items: [], continuation: null, estimatedResults: 0 } }),
    );
  });

  test("typing shows suggestions and clicking one runs the search", async ({ page }) => {
    await page.goto("/about");
    const search = page.getByRole("textbox", { name: "Search" });

    await search.fill("lofi");
    const listbox = page.getByRole("listbox");
    await expect(listbox).toBeVisible();
    await expect(listbox.getByRole("option")).toHaveText(["lofi hip hop", "lofi beats"]);

    await listbox.getByRole("option", { name: "lofi beats" }).click();
    await expect(page).toHaveURL(/\/search\?q=lofi/);
    expect(new URL(page.url()).searchParams.get("q")).toBe("lofi beats");
    await expect(page.getByRole("heading", { name: 'Results for "lofi beats"' })).toBeVisible();
  });

  test("arrow keys highlight a suggestion and Enter selects it", async ({ page }) => {
    await page.goto("/about");
    const search = page.getByRole("textbox", { name: "Search" });

    await search.fill("lofi");
    const options = page.getByRole("listbox").getByRole("option");
    await expect(options.first()).toBeVisible();

    await search.press("ArrowDown");
    await expect(options.first()).toHaveAttribute("aria-selected", "true");
    await search.press("ArrowDown");
    await expect(options.nth(1)).toHaveAttribute("aria-selected", "true");
    await search.press("Enter");

    await expect(page).toHaveURL(/\/search\?q=lofi/);
    expect(new URL(page.url()).searchParams.get("q")).toBe("lofi beats");
  });

  test("Escape and clicking outside dismiss the suggestions", async ({ page }) => {
    await page.goto("/about");
    const search = page.getByRole("textbox", { name: "Search" });

    await search.fill("lofi");
    await expect(page.getByRole("listbox")).toBeVisible();
    await search.press("Escape");
    await expect(page.getByRole("listbox")).toHaveCount(0);

    await search.fill("lof");
    await search.fill("lofi");
    await expect(page.getByRole("listbox")).toBeVisible();
    await page.getByRole("heading", { name: "About Yutooob" }).click();
    await expect(page.getByRole("listbox")).toHaveCount(0);
  });

  test("the clear button removes the current query", async ({ page }) => {
    await page.goto("/about");
    const search = page.getByRole("textbox", { name: "Search" });

    await search.fill("lofi");
    const clear = page.getByRole("button", { name: "Clear search" });
    await expect(clear).toBeVisible();
    await clear.click();

    await expect(search).toHaveValue("");
    await expect(clear).toHaveCount(0);
    await expect(page.getByRole("listbox")).toHaveCount(0);
  });
});
