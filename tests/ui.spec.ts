import { readFileSync } from "node:fs";
import path from "node:path";
import { test, expect } from "@playwright/test";

const { version: APP_VERSION } = JSON.parse(
  readFileSync(path.resolve(__dirname, "../packages/desktop/package.json"), "utf8"),
) as { version: string };

test.describe("Frontend UI", () => {
  test("anonymous landing opens the popular overview", async ({ page }) => {
    await page.goto("/");
    await expect(page).toHaveURL(/\/popular$/);
    await expect(page.getByRole("heading", { name: "Popular on this instance" })).toBeVisible({
      timeout: 15_000,
    });
  });

  test("search navigates and shows results", async ({ page }) => {
    await page.goto("/subscriptions");
    await page.fill('input[placeholder="Search"]', "never gonna give you up");
    await page.click('button[type="submit"]');

    await expect(page).toHaveURL(/\/search\?q=/);
    await expect(page.locator('a[href^="/watch?v="]').first()).toBeVisible({
      timeout: 20_000,
    });
  });

  test("channel link in a search result opens that channel", async ({ page }) => {
    test.setTimeout(60_000);
    await page.goto("/search?q=lofi");

    const channelLinks = page.locator("a[href^='/channel/']");
    await expect(channelLinks.first()).toBeVisible({ timeout: 20_000 });
    const href = await channelLinks.first().getAttribute("href");
    // Search results used to put the *video* id in the channel link, which the
    // channel page then answered with "Channel not found or unavailable".
    expect(href).toMatch(/^\/channel\/UC[\w-]{22}$/);

    await channelLinks.first().click();
    await expect(page).toHaveURL(new RegExp(`${href}$`));
    await expect(page.locator(".text-destructive")).toHaveCount(0);
    await expect(page.locator("h1")).not.toHaveText(/Channel not found/, { timeout: 20_000 });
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

  test("channel header shows the banner and paints the avatar over it", async ({ page }) => {
    test.setTimeout(90_000);
    await page.goto("/channel/UCKOvOaJv4GK-oDqx-sj7VVg");
    await expect(page.locator("h1")).toHaveText("Chubbyemu", { timeout: 45_000 });

    // The banner uses the source image's wide aspect ratio (YouTube's strip is
    // 2560x424), so object-cover does not crop the artwork on wide viewports.
    const banner = page.getByTestId("channel-banner");
    const box = (await banner.boundingBox())!;
    expect(Math.abs(box.width / box.height - 2560 / 424)).toBeLessThan(0.15);

    // The avatar overlaps the banner and must be painted above it: as a plain
    // static image inside a relative banner it used to vanish behind the image.
    const avatar = page.getByTestId("channel-avatar");
    const avatarBox = (await avatar.boundingBox())!;
    expect(avatarBox.y).toBeLessThan(box.y + box.height);
    const topmost = await page.evaluate(
      ({ x, y }) => document.elementFromPoint(x, y)?.tagName ?? null,
      { x: avatarBox.x + avatarBox.width / 2, y: avatarBox.y + avatarBox.height / 2 },
    );
    expect(topmost).toBe("IMG");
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

  test("browser tab shows the video title and follows navigation", async ({ page }) => {
    test.setTimeout(90_000);
    await page.goto("/watch?v=J2aJlb-bmuM");

    const heading = page.locator("h1");
    await expect(heading).toBeVisible({ timeout: 30_000 });
    const firstTitle = (await heading.innerText()).trim();
    expect(firstTitle.length).toBeGreaterThan(0);
    await expect.poll(() => page.title()).toBe(`${firstTitle} - Yutooob`);

    // Opening a recommendation keeps the WatchPage component alive (same route,
    // new query), so the tab has to follow the data rather than the mount.
    const recommendation = page
      .getByTestId("related-videos")
      .locator("a[href^='/watch?v=']")
      .first();
    await recommendation.click();

    await expect.poll(() => heading.innerText(), { timeout: 30_000 }).not.toBe(firstTitle);
    const nextTitle = (await heading.innerText()).trim();
    await expect.poll(() => page.title()).toBe(`${nextTitle} - Yutooob`);
  });

  test("watch page shows a full-width player and a scrollable recommendations shelf", async ({
    page,
  }) => {
    test.setTimeout(90_000);
    await page.goto("/watch?v=J2aJlb-bmuM");

    const shelf = page.getByTestId("related-videos");
    await expect(shelf.getByRole("heading", { name: "Related videos" })).toBeVisible({
      timeout: 30_000,
    });
    const cards = shelf.locator("a[href^='/watch?v=']");
    await expect(cards.first()).toBeVisible({ timeout: 30_000 });
    expect(await cards.count()).toBeGreaterThan(3);

    // Theater-style layout: the player fills the content width rather than
    // sitting in the old 5xl column next to a sidebar.
    const playerWidth = (await page.locator("#player-container").boundingBox())!.width;
    const viewport = page.viewportSize()!;
    expect(playerWidth).toBeGreaterThan(viewport.width * 0.9);

    // The shelf scrolls sideways instead of making the page taller.
    const scroller = shelf.getByTestId("related-scroller");
    expect(await scroller.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeGreaterThan(0);
    await scroller.evaluate((el) => {
      el.scrollLeft = 600;
    });
    await expect.poll(() => scroller.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0);

    // A recommendation links to another watch page.
    const href = await cards.first().getAttribute("href");
    expect(href).toMatch(/^\/watch\?v=[A-Za-z0-9_-]{11}$/);
    await cards.first().click();
    // Escape the href before it becomes a pattern: it contains a "?".
    await expect(page).toHaveURL(new RegExp(`${href!.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`));
    await expect(page.locator("h1")).toBeVisible({ timeout: 30_000 });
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

    // Comments can be collapsed and expanded again; scrolled into the thread,
    // the toggle stays where it was on screen instead of the page jumping.
    const hide = comments.getByRole("button", { name: "Hide comments" });
    await items.last().scrollIntoViewIfNeeded();
    await hide.evaluate((element) => element.scrollIntoView({ block: "center" }));
    const before = (await hide.boundingBox())!;
    await hide.click();
    await expect(items).toHaveCount(0);
    const show = comments.getByRole("button", { name: "Show comments" });
    const after = (await show.boundingBox())!;
    expect(Math.abs(after.y - before.y)).toBeLessThan(2);
    expect(after.width).toBe(before.width);
    await show.click();
    await expect(items.first()).toBeVisible();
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

  test("theme toggle flips and survives a reload", async ({ page }) => {
    const isDark = () => page.evaluate(() => document.documentElement.classList.contains("dark"));

    await page.goto("/subscriptions");
    const before = await isDark();

    await page.getByRole("button", { name: /Switch to (dark|light) theme/ }).click();
    expect(await isDark()).toBe(!before);

    await page.reload();
    expect(await isDark()).toBe(!before);
  });

  test("navbar logo lands on the popular overview for anonymous visitors", async ({ page }) => {
    await page.goto("/search?q=test");
    await page.click("text=Yutooob");
    await expect(page).toHaveURL(/\/popular$/);
  });

  test("the brand icon is linked and served in every format", async ({ request }) => {
    const document = await request.get("/");
    expect(document.ok()).toBe(true);
    const html = await document.text();
    // Relative, so they follow the <base href> of a BASE_PATH deployment.
    expect(html).toContain('<base href="/"');
    expect(html).toContain('href="favicon.svg"');
    expect(html).toContain('href="favicon-32.png"');
    expect(html).toContain('href="apple-touch-icon.png"');

    const svg = await request.get("/favicon.svg");
    expect(svg.ok()).toBe(true);
    expect(svg.headers()["content-type"]).toContain("image/svg+xml");
    // The mark is our own artwork — a ":^)" with a play-button nose, not the
    // design-tool export it replaced.
    const markup = await svg.text();
    expect(markup).toContain("Yutooob");
    expect(markup).toContain("ff0033");
    // No external references: the artwork is entirely in the file.
    expect(markup).not.toContain("xlink:href");

    for (const path of ["/favicon-32.png", "/apple-touch-icon.png"]) {
      const png = await request.get(path);
      expect(png.ok(), path).toBe(true);
      expect(png.headers()["content-type"]).toContain("image/png");
    }
  });

  test("the web app manifest and share image are linked and served", async ({ request }) => {
    const html = await (await request.get("/")).text();
    expect(html).toContain('<link rel="manifest" href="manifest.webmanifest"');
    expect(html).toContain('property="og:image" content="/og-image.png"');

    const manifest = await (await request.get("/manifest.webmanifest")).json();
    expect(manifest.start_url).toBe("./");
    expect(manifest.display).toBe("standalone");
    for (const icon of manifest.icons) {
      const file = await request.get(`/${icon.src}`);
      expect(file.ok(), icon.src).toBe(true);
    }
    expect(manifest.icons.some((icon: { purpose?: string }) => icon.purpose === "maskable")).toBe(
      true,
    );

    for (const path of ["/og-image.png", "/sw.js"]) {
      expect((await request.get(path)).ok(), path).toBe(true);
    }
  });

  test("the about page carries build identity, licence and credits", async ({ page }) => {
    await page.goto("/about");

    await expect(page.getByRole("heading", { name: "About Yutooob" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Licence" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Unlicense" })).toBeVisible();
    await expect(page.getByRole("link", { name: "MIT License" })).toBeVisible();

    // Both build identity fields are always rendered, "unknown" at worst.
    await expect(page.getByText("Version")).toBeVisible();
    await expect(page.getByText(APP_VERSION, { exact: true })).toBeVisible();
    await expect(page.getByText("Commit")).toBeVisible();

    // The SponsorBlock data licence requires attribution, and attribution has to
    // be reachable while signed out — which is where an anonymous reader is.
    await expect(page.getByRole("link", { name: /SponsorBlock/ })).toBeVisible();
    await expect(page.getByText(/CC BY-NC-SA 4\.0/).first()).toBeVisible();
    await expect(page.getByRole("link", { name: "Third-party licences" })).toHaveAttribute(
      "href",
      "/licenses.txt",
    );
  });

  test("the navbar reaches the about page", async ({ page }) => {
    await page.goto("/search?q=test");
    await page.getByRole("link", { name: "About Yutooob" }).click();

    await expect(page).toHaveURL(/\/about$/);
    await expect(page.getByRole("heading", { name: "About Yutooob" })).toBeVisible();
  });
});
