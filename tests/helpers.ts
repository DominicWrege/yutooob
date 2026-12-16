import { expect, type Page } from "@playwright/test";

/** A stable, public channel used by the subscription tests. */
export const TEST_CHANNEL = {
  channelId: "UCXuqSBlHAE6Xw-yeJA0Tunw", // Linus Tech Tips
  channelName: "Linus Tech Tips",
  channelThumbnail:
    "https://yt3.googleusercontent.com/gnvYLhXy8FAlPXZ2RTrkrgj-5kyt0vdE2FUGVOiKGdEZIa-wN5A-7nwZBlWJLzUMmoh1NWAU=s160-c-k-c0x00ffffff-no-rj",
};

type Json = Record<string, any> | any[] | null;

/** Call the API from the page so the session cookie travels with the request. */
export async function callApi(
  page: Page,
  path: string,
  init?: { method?: string; body?: unknown },
): Promise<{ status: number; body: Json }> {
  return page.evaluate(
    async ({ path, method, body }) => {
      const res = await fetch(`/api${path}`, {
        method,
        headers: body ? { "content-type": "application/json" } : undefined,
        body: body ? JSON.stringify(body) : undefined,
      });
      const text = await res.text();
      return { status: res.status, body: text ? JSON.parse(text) : null };
    },
    { path, method: init?.method ?? "GET", body: init?.body },
  );
}

/**
 * Call the API and keep the raw body, for endpoints that are not JSON (OPML
 * exports) or that take a non-JSON request body (OPML imports).
 */
export async function callApiText(
  page: Page,
  path: string,
  init?: { method?: string; body?: string; contentType?: string },
): Promise<{ status: number; text: string; contentType: string; disposition: string }> {
  return page.evaluate(
    async ({ path, method, body, contentType }) => {
      const headers: Record<string, string> = {};
      if (contentType) headers["content-type"] = contentType;

      const res = await fetch(`/api${path}`, { method, headers, body });
      return {
        status: res.status,
        text: await res.text(),
        contentType: res.headers.get("content-type") ?? "",
        disposition: res.headers.get("content-disposition") ?? "",
      };
    },
    {
      path,
      method: init?.method ?? "GET",
      body: init?.body,
      contentType: init?.contentType,
    },
  );
}

/** Sign in through the fixture provider started by playwright.config.ts. */
export async function signInAs(page: Page, username: string, displayName: string): Promise<void> {
  await page.goto("/");
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL(/localhost:9091\/interaction\//, { timeout: 20_000 });
  await page.fill('input[name="login"]', username);
  await page.fill('input[name="password"]', "not-a-real-password");
  await page.locator('button[type="submit"]').click();

  const consent = page.getByRole("button", { name: "Continue" });
  await expect(consent).toBeVisible({ timeout: 20_000 });
  await consent.click();

  await expect(page.getByRole("button", { name: `Account menu for ${displayName}` })).toBeVisible({
    timeout: 20_000,
  });
}

export async function signIn(page: Page): Promise<void> {
  await signInAs(page, "alice", "Alice Anderson");
}

/** The test database persists between runs, so start from a known state. */
export async function unsubscribeAll(page: Page): Promise<void> {
  const { body } = await callApi(page, "/subscriptions");
  const channels: { channelId: string }[] = (body as any)?.channels ?? [];
  for (const channel of channels) {
    await callApi(page, `/subscriptions/${channel.channelId}`, { method: "DELETE" });
  }
}
