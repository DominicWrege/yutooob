import { test, expect } from "@playwright/test";
import { TEST_CHANNEL, signIn, unsubscribeAll } from "./helpers";

test.describe("Subscriptions in the UI", () => {
  test("subscribes from a channel page and lists it on the subscriptions page", async ({
    page,
  }) => {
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
    await expect(page.getByText(TEST_CHANNEL.channelName).first()).toBeVisible({
      timeout: 30_000,
    });

    // Manage list: unsubscribing empties the page again.
    await page.getByRole("button", { name: "Unsubscribe" }).first().click();
    await expect(page.getByText("You are not subscribed to any channel yet.")).toBeVisible({
      timeout: 15_000,
    });
  });
});
