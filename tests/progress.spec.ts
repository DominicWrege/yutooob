import { expect, test } from "@playwright/test";
import { callApi, signIn } from "./helpers";

/**
 * Per-account playback positions. They are stored server-side so a half-watched
 * video resumes on any device, and a position at either end of the video is not
 * worth keeping: too near the start is noise, near the end means "finished".
 */
const API_BASE = "http://localhost:3001/api";
const VIDEO = "dQw4w9WgXcQ";

test.describe("Watch progress API", () => {
  test("rejects unauthenticated requests", async ({ request }) => {
    expect((await request.get(`${API_BASE}/progress/${VIDEO}`)).status()).toBe(401);

    const put = await request.put(`${API_BASE}/progress/${VIDEO}`, {
      data: { position: 30, duration: 100 },
    });
    expect(put.status()).toBe(401);
  });

  test("saves a position, returns it, and drops it once the video is finished", async ({
    page,
  }) => {
    await signIn(page);

    // The test database persists between runs; start from no position.
    await callApi(page, `/progress/${VIDEO}`, { method: "PUT", body: { position: 0, duration: 0 } });
    expect(((await callApi(page, `/progress/${VIDEO}`)).body as any).progress).toBeNull();

    const saved = await callApi(page, `/progress/${VIDEO}`, {
      method: "PUT",
      body: { position: 42.4, duration: 200 },
    });
    expect(saved.status).toBe(200);
    // Positions are whole seconds: the player reports fractions.
    expect((saved.body as any).progress).toMatchObject({
      positionSeconds: 42,
      durationSeconds: 200,
    });

    const restored = await callApi(page, `/progress/${VIDEO}`);
    expect((restored.body as any).progress).toMatchObject({
      positionSeconds: 42,
      durationSeconds: 200,
    });

    // Within ten seconds of the end the row is cleared, so the next open
    // starts from the beginning instead of resuming at the credits.
    const finished = await callApi(page, `/progress/${VIDEO}`, {
      method: "PUT",
      body: { position: 195, duration: 200 },
    });
    expect(finished.status).toBe(200);
    expect((finished.body as any).progress).toBeNull();
    expect(((await callApi(page, `/progress/${VIDEO}`)).body as any).progress).toBeNull();
  });

  test("rejects a malformed video id and a negative position", async ({ page }) => {
    await signIn(page);

    expect((await callApi(page, "/progress/nope")).status).toBe(400);
    const bad = await callApi(page, `/progress/${VIDEO}`, {
      method: "PUT",
      body: { position: -1, duration: 100 },
    });
    expect(bad.status).toBe(400);
  });
});
