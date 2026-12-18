import { test, expect } from "@playwright/test";
import { TEST_CHANNEL, callApi, signIn, unsubscribeAll } from "./helpers";

test.describe("Subscriptions in the UI", () => {
  test("signed-in landing opens the subscription feed", async ({ page }) => {
    test.setTimeout(120_000);
    await signIn(page);

    await page.goto("/");
    await expect(page).toHaveURL(/\/subscriptions/);
    await expect(page.getByRole("heading", { name: "Latest" })).toBeVisible({ timeout: 30_000 });
  });

  test("subscribes from a channel page and lists it on the channels page", async ({ page }) => {
    test.setTimeout(120_000);
    await signIn(page);
    await unsubscribeAll(page);

    await page.goto(`/channel/${TEST_CHANNEL.channelId}`);
    await expect(page.getByRole("heading", { name: TEST_CHANNEL.channelName })).toBeVisible({
      timeout: 30_000,
    });

    await page.getByRole("button", { name: "Subscribe", exact: true }).click();
    await expect(page.getByRole("button", { name: "Subscribed", exact: true })).toBeVisible({
      timeout: 15_000,
    });

    await page.goto("/subscriptions");
    await expect(page.getByRole("heading", { name: "Latest" })).toBeVisible();
    // The subscription feed only carries videos; channels have their own page.
    await expect(page.getByRole("heading", { name: "Channels" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Unsubscribe" })).toHaveCount(0);

    await page.goto("/channels");
    await expect(page.getByText(TEST_CHANNEL.channelName).first()).toBeVisible({
      timeout: 30_000,
    });

    // Manage list: unsubscribing empties the page again.
    await page.getByRole("button", { name: "Unsubscribe" }).first().click();
    await expect(page.getByText("Import an OPML file", { exact: false })).toBeVisible({
      timeout: 15_000,
    });
  });

  test("the feed loads another page when scrolled", async ({ page }) => {
    test.setTimeout(180_000);
    await signIn(page);
    await unsubscribeAll(page);
    await callApi(page, "/subscriptions", { method: "POST", body: TEST_CHANNEL });

    const feed = await callApi(page, "/subscriptions/feed");
    const hasMore = Boolean((feed.body as any)?.continuation);

    await page.goto("/subscriptions");
    const cards = page.locator("a[href^='/watch?v=']");
    await expect(cards.first()).toBeVisible({ timeout: 60_000 });
    const initial = await cards.count();

    if (hasMore) {
      await page.mouse.wheel(0, 30_000);
      await expect.poll(() => cards.count(), { timeout: 60_000 }).toBeGreaterThan(initial);
    }

    await callApi(page, `/subscriptions/${TEST_CHANNEL.channelId}`, { method: "DELETE" });
  });

  test("offers a prominent import action when there are no subscriptions", async ({ page }) => {
    test.setTimeout(120_000);
    await signIn(page);
    await unsubscribeAll(page);

    await page.goto("/subscriptions");
    await expect(page.getByText("No subscriptions yet")).toBeVisible({ timeout: 30_000 });
    const content = page.locator('[data-slot="empty-content"]');
    const button = content.getByRole("button", { name: "Import OPML", exact: true });
    await expect(button).toBeVisible();
    const contentBox = (await content.boundingBox())!;
    const buttonBox = (await button.boundingBox())!;
    expect(buttonBox.width).toBeGreaterThan(contentBox.width - 2);
  });

  test("imports and exports the subscription list as OPML", async ({ page }) => {
    test.setTimeout(120_000);
    await signIn(page);
    await unsubscribeAll(page);

    await page.goto("/channels");
    await expect(page.getByText("Import an OPML file", { exact: false })).toBeVisible({
      timeout: 30_000,
    });

    const imported = "UCzyxwvutsrqponmlkjihgfe"; // 22 characters after "UC"
    const opml = `<?xml version="1.0" encoding="UTF-8"?>
<opml version="2.0"><body>
  <outline text="Imported Channel" type="rss" xmlUrl="https://www.youtube.com/feeds/videos.xml?channel_id=${imported}" />
</body></opml>`;

    // The input is visually hidden behind the Import button, as usual.
    await page.locator('input[type="file"]').setInputFiles({
      name: "subscriptions.opml",
      mimeType: "text/x-opml",
      buffer: Buffer.from(opml),
    });

    await expect(page.getByText("Imported 1 channel")).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText("Imported Channel")).toBeVisible({ timeout: 15_000 });

    const download = page.waitForEvent("download");
    await page.getByRole("button", { name: "Export OPML" }).click();
    expect((await download).suggestedFilename()).toBe("yutooob-subscriptions.opml");

    await page.getByRole("button", { name: "Unsubscribe" }).first().click();
    await expect(page.getByText("Import an OPML file", { exact: false })).toBeVisible({
      timeout: 15_000,
    });
  });
});
