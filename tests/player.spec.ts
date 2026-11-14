import { test, expect } from "@playwright/test";

test("player loads and starts playback", async ({ page }) => {
  // SABR negotiation plus segment delivery can be slow on a cold session.
  test.setTimeout(60_000);

  page.on("console", (msg) => console.log("PAGE:", msg.type(), msg.text()));

  await page.goto("/watch?v=J2aJlb-bmuM");

  // 1. Player container must be visible
  const container = page.locator("#player-container");
  await expect(container).toBeVisible({ timeout: 15_000 });

  // 2. Wait for Shaka to attach and start loading (give SABR time)
  await page.waitForTimeout(8000);

  // 3. No error text on the page
  const errorText = await page.locator(".text-destructive").allTextContents();

  const shakaError = errorText.find((t) => t.includes("Shaka Error"));
  if (shakaError) console.log("Shaka error:", shakaError);
  expect(shakaError).toBeFalsy();

  const containerError = errorText.find((t) => t.includes("Player container not found"));
  expect(containerError).toBeFalsy();

  // 4. A <video> element must exist somewhere on the page
  const videos = page.locator("video");
  await expect(videos.first()).toBeAttached({ timeout: 5000 });

  // 5. Video must have loaded metadata (readyState >= HAVE_METADATA = 1)
  const readyState = await videos.first().evaluate((el: HTMLVideoElement) => el.readyState);
  expect(readyState).toBeGreaterThanOrEqual(1);

  // 6. Playback actually advances. Unmuted autoplay is blocked until a user
  // gesture, so start it explicitly and watch the clock move.
  await videos.first().evaluate((el: HTMLVideoElement) => el.play());
  await expect
    .poll(
      () => videos.first().evaluate((el: HTMLVideoElement) => el.currentTime),
      { timeout: 25_000 },
    )
    .toBeGreaterThan(0);
});
