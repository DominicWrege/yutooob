import { test, expect } from "@playwright/test";

test("manifest loads in Shaka Player", async ({ page }) => {
  // Capture console logs from the page
  page.on("console", (msg) => console.log("PAGE:", msg.type(), msg.text()));

  // Navigate to watch page
  await page.goto("/watch?v=J2aJlb-bmuM");

  // Check that the manifest is fetchable
  //const manifestRes = await page.request.get("/api/youtube/manifest/J2aJlb-bmuM.mpd");
  //expect(manifestRes.status()).toBe(200);
  //const manifestText = await manifestRes.text();
  //expect(manifestText).toContain("sabr://");

  // Check that no Shaka error is displayed on the page
  // (give Shaka time to try loading the manifest)
  await page.waitForTimeout(3000);

  const errorText = await page.locator(".text-destructive").allTextContents();
  const shakaError = errorText.find((t) => t.includes("Shaka Error"));
  if (shakaError) {
    console.log("Shaka error found on page:", shakaError);
  }
  expect(shakaError).toBeFalsy();

  // Guard: "Player container not found" must never appear
  const containerError = errorText.find((t) => t.includes("Player container not found"));
  expect(containerError).toBeFalsy();

  // Verify player container exists
  await expect(page.locator("#player-container")).toBeVisible();
});
