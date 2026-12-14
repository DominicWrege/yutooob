import { test, expect } from "@playwright/test";

const API_BASE = "http://localhost:3001/api";

test.describe("API endpoints", () => {
  test("health check returns ok", async ({ request }) => {
    const res = await request.get(`${API_BASE}/health`);
    expect(res.status()).toBe(200);
    expect(await res.json()).toEqual({ status: "ok" });
  });

  test("client config exposes the anonymous landing path", async ({ request }) => {
    const res = await request.get(`${API_BASE}/config`);
    expect(res.status()).toBe(200);
    // Defaults to the Rick Astley video; LANDING_URL overrides it. The player
    // reads `sponsorBlock.enabled` before asking for segments at all.
    expect(await res.json()).toEqual({
      landingUrl: "/watch?v=dQw4w9WgXcQ",
      sponsorBlock: { enabled: true },
    });
  });

  test("search returns results", async ({ request }) => {
    const res = await request.get(`${API_BASE}/youtube/search?q=never+gonna+give+you+up`);
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body).toHaveProperty("items");
    expect(body).toHaveProperty("estimatedResults");
    expect(Array.isArray(body.items)).toBe(true);
    expect(body.items.length).toBeGreaterThan(0);
  });

  test("search results point at the channel, not the video", async ({ request }) => {
    const res = await request.get(`${API_BASE}/youtube/search?q=lofi`);
    expect(res.status()).toBe(200);
    const body = await res.json();
    const item = body.items.find((entry: any) => entry.channel?.id);
    expect(item).toBeTruthy();
    // YouTube channel ids start with "UC"; a video id here would make the
    // channel page 404 when a search result's channel link is clicked.
    expect(item.channel.id).toMatch(/^UC[\w-]{22}$/);
    expect(item.channel.id).not.toBe(item.id);

    const channel = await request.get(`${API_BASE}/youtube/channel/${item.channel.id}`);
    expect(channel.status()).toBe(200);
    expect(await channel.json()).toHaveProperty("id", item.channel.id);
  });

  test("search pages through a continuation", async ({ request }) => {
    const first = await request.get(`${API_BASE}/youtube/search?q=lofi`);
    const page = await first.json();
    expect(typeof page.continuation).toBe("string");

    const second = await request.get(
      `${API_BASE}/youtube/search?q=lofi&continuation=${encodeURIComponent(page.continuation)}`,
    );
    expect(second.status()).toBe(200);
    const next = await second.json();
    expect(next.items.length).toBeGreaterThan(0);

    const seen = new Set(page.items.map((item: any) => item.id));
    expect(next.items.some((item: any) => !seen.has(item.id))).toBe(true);
  });

  test("search rejects an unknown cursor", async ({ request }) => {
    const res = await request.get(`${API_BASE}/youtube/search?q=lofi&continuation=not-a-cursor`);
    expect(res.status()).toBe(410);
  });

  test("search rejects empty query", async ({ request }) => {
    const res = await request.get(`${API_BASE}/youtube/search?q=`);
    expect(res.status()).toBe(400);
  });

  test("search suggestions answer a list of query strings", async ({ request }) => {
    const res = await request.get(`${API_BASE}/youtube/suggestions?q=never+gonna`);
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(Array.isArray(body.suggestions)).toBe(true);
    expect(body.suggestions.every((item: unknown) => typeof item === "string")).toBe(true);
  });

  test("search suggestions reject an empty query", async ({ request }) => {
    const res = await request.get(`${API_BASE}/youtube/suggestions?q=`);
    expect(res.status()).toBe(400);
  });

  test("video info returns details", async ({ request }) => {
    const res = await request.get(`${API_BASE}/youtube/video/J2aJlb-bmuM`);
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body).toHaveProperty("id", "J2aJlb-bmuM");
    expect(body).toHaveProperty("title");
    expect(body).toHaveProperty("channel");
    expect(body).toHaveProperty("duration");
    expect(body.title.length).toBeGreaterThan(0);
    // The full description comes from the watch page, not the player response.
    expect(body.description?.length).toBeGreaterThan(0);
    // The player response nests the channel, so this must not be the video id.
    expect(body.channel.id).not.toBe(body.id);
    expect(body.channel.id).toMatch(/^UC[\w-]+$/);
    expect(body.channel.name.length).toBeGreaterThan(0);
    expect(body.publishedAt).not.toBeNull();
  });

  test("related videos return normalised recommendations", async ({ request }) => {
    const res = await request.get(`${API_BASE}/youtube/related/J2aJlb-bmuM`);
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body.items.length).toBeGreaterThan(0);

    for (const item of body.items) {
      expect(item.id).toMatch(/^[A-Za-z0-9_-]{11}$/);
      // The video being watched is never recommended back to itself.
      expect(item.id).not.toBe("J2aJlb-bmuM");
      expect(item.title.length).toBeGreaterThan(0);
      expect(item.thumbnails.length).toBeGreaterThan(0);
      expect(typeof item.isLive).toBe("boolean");
      // A live stream has no length; anything else must have one. (YouTube
      // sometimes recommends a live stream here, which is why this is not
      // unconditional.)
      if (!item.isLive) expect(item.duration).toBeGreaterThan(0);
    }

    // Watch-next lockups name the channel but expose no channel id, so the card
    // can only show it as text; the SPA must not link to an empty channel.
    const [first] = body.items;
    expect(first.channel.name.length).toBeGreaterThan(0);
    expect(first.channel.id).toBe("");
    expect(first.thumbnails[0].width).toBeGreaterThan(0);
  });

  test("related videos page through a continuation", async ({ request }) => {
    const first = await request.get(`${API_BASE}/youtube/related/J2aJlb-bmuM`);
    const page = await first.json();
    expect(typeof page.continuation).toBe("string");

    const second = await request.get(
      `${API_BASE}/youtube/related/J2aJlb-bmuM?continuation=${encodeURIComponent(page.continuation)}`,
    );
    expect(second.status()).toBe(200);
    const next = await second.json();
    expect(next.items.length).toBeGreaterThan(0);

    const seen = new Set(page.items.map((item: any) => item.id));
    expect(next.items.some((item: any) => !seen.has(item.id))).toBe(true);
  });

  test("related videos reject an unknown cursor", async ({ request }) => {
    const res = await request.get(
      `${API_BASE}/youtube/related/J2aJlb-bmuM?continuation=not-a-cursor`,
    );
    expect(res.status()).toBe(410);
  });

  test("related videos reject a malformed video id", async ({ request }) => {
    const res = await request.get(`${API_BASE}/youtube/related/bad`);
    expect(res.status()).toBe(400);
  });

  test("related videos answer 404 for an unknown video", async ({ request }) => {
    // A well-formed id that does not exist: the watch page itself is missing.
    const res = await request.get(`${API_BASE}/youtube/related/aaaaaaaaaaa`);
    expect(res.status()).toBe(404);
  });

  test("video comments return normalised entries", async ({ request }) => {
    const res = await request.get(`${API_BASE}/youtube/comments/J2aJlb-bmuM`);
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body.items.length).toBeGreaterThan(0);
    expect(body.estimatedResults).toBeGreaterThan(0);

    const [first] = body.items;
    expect(first.id.length).toBeGreaterThan(0);
    expect(first.author).toHaveProperty("name");
    expect(first.author.name.length).toBeGreaterThan(0);
    expect(typeof first.content).toBe("string");
    expect(typeof first.isPinned).toBe("boolean");
    expect(typeof first.isHearted).toBe("boolean");
    expect(typeof first.author.isChannelOwner).toBe("boolean");
    // Ages are rendered as relative text and parsed back into a timestamp.
    expect(Number.isNaN(new Date(first.publishedAt).getTime())).toBe(false);
    expect(first.likeCount === null || first.likeCount >= 0).toBe(true);
  });

  test("video comments page through a continuation", async ({ request }) => {
    const first = await request.get(`${API_BASE}/youtube/comments/J2aJlb-bmuM`);
    const page = await first.json();
    expect(typeof page.continuation).toBe("string");

    const second = await request.get(
      `${API_BASE}/youtube/comments/J2aJlb-bmuM?continuation=${encodeURIComponent(page.continuation)}`,
    );
    expect(second.status()).toBe(200);
    const next = await second.json();
    expect(next.items.length).toBeGreaterThan(0);

    const seen = new Set(page.items.map((item: any) => item.id));
    expect(next.items.every((item: any) => !seen.has(item.id))).toBe(true);
    // The total is a header on the first page only, so the cursor carries it.
    expect(next.estimatedResults).toBe(page.estimatedResults);

    // Cursors are single-use: replaying one is a stale cursor, not another page.
    const replay = await request.get(
      `${API_BASE}/youtube/comments/J2aJlb-bmuM?continuation=${encodeURIComponent(page.continuation)}`,
    );
    expect(replay.status()).toBe(410);
  });

  test("video comments sort newest first", async ({ request }) => {
    const top = await (await request.get(`${API_BASE}/youtube/comments/J2aJlb-bmuM`)).json();
    const newest = await (
      await request.get(`${API_BASE}/youtube/comments/J2aJlb-bmuM?sort=new`)
    ).json();

    expect(newest.items.length).toBeGreaterThan(0);
    // Both sorts read the same thread, so the first page must differ.
    const topIds = new Set(top.items.map((item: any) => item.id));
    expect(newest.items.some((item: any) => !topIds.has(item.id))).toBe(true);
  });

  test("video comments reject an unknown cursor", async ({ request }) => {
    const res = await request.get(
      `${API_BASE}/youtube/comments/J2aJlb-bmuM?continuation=not-a-cursor`,
    );
    expect(res.status()).toBe(410);
  });

  test("video comments reject a malformed id", async ({ request }) => {
    const res = await request.get(`${API_BASE}/youtube/comments/short`);
    expect(res.status()).toBe(400);
  });

  test("video comments are empty when the video has them turned off", async ({ request }) => {
    // Comments on YouTube Rewind 2018 were disabled and have stayed that way.
    const res = await request.get(`${API_BASE}/youtube/comments/YbJOTdZBX1g`);
    expect(res.status()).toBe(200);
    expect(await res.json()).toEqual({ items: [], continuation: null, estimatedResults: null });
  });

  test("channel metadata parses counts", async ({ request }) => {
    const res = await request.get(`${API_BASE}/youtube/channel/UCXuqSBlHAE6Xw-yeJA0Tunw`);
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body).toHaveProperty("id", "UCXuqSBlHAE6Xw-yeJA0Tunw");
    expect(body.name.length).toBeGreaterThan(0);
    // Counts are scraped from display text, so a layout change shows up here.
    expect(body.subscriberCount).toBeGreaterThan(0);
    expect(body.videoCount).toBeGreaterThan(0);
  });

  test("channel videos return playable entries", async ({ request }) => {
    const res = await request.get(`${API_BASE}/youtube/channel/UCXuqSBlHAE6Xw-yeJA0Tunw/videos`);
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body.items.length).toBeGreaterThan(0);
    const [first] = body.items;
    expect(first.id).toMatch(/^[\w-]{11}$/);
    expect(first.duration).toBeGreaterThan(0);
    expect(first.channel).toHaveProperty("id", "UCXuqSBlHAE6Xw-yeJA0Tunw");
  });

  test("video info rejects a malformed id", async ({ request }) => {
    const res = await request.get(`${API_BASE}/youtube/video/short`);
    expect(res.status()).toBe(400);
  });

  test("channel videos page through a continuation", async ({ request }) => {
    const first = await request.get(`${API_BASE}/youtube/channel/UCXuqSBlHAE6Xw-yeJA0Tunw/videos`);
    const page = await first.json();
    expect(typeof page.continuation).toBe("string");

    const second = await request.get(
      `${API_BASE}/youtube/channel/UCXuqSBlHAE6Xw-yeJA0Tunw/videos?continuation=${encodeURIComponent(page.continuation)}`,
    );
    expect(second.status()).toBe(200);
    const next = await second.json();
    expect(next.items.length).toBeGreaterThan(0);

    const seen = new Set(page.items.map((item: any) => item.id));
    expect(next.items.every((item: any) => !seen.has(item.id))).toBe(true);
    // Continuation pages keep the channel context supplied by the cursor.
    expect(next.items[0].channel.id).toBe("UCXuqSBlHAE6Xw-yeJA0Tunw");
  });

  test("channel videos reject an unknown cursor", async ({ request }) => {
    const res = await request.get(
      `${API_BASE}/youtube/channel/UCXuqSBlHAE6Xw-yeJA0Tunw/videos?continuation=nope`,
    );
    expect(res.status()).toBe(410);
  });

  test("channel shorts return playable entries", async ({ request }) => {
    const res = await request.get(`${API_BASE}/youtube/channel/UCXuqSBlHAE6Xw-yeJA0Tunw/shorts`);
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body.items.length).toBeGreaterThan(0);
    const [first] = body.items;
    expect(first.id).toMatch(/^[\w-]{11}$/);
    expect(first.title.length).toBeGreaterThan(0);
    expect(first.thumbnails.length).toBeGreaterThan(0);
    expect(first.viewCount).toBeGreaterThan(0);
  });

  test("channel shorts page through a continuation", async ({ request }) => {
    const first = await request.get(`${API_BASE}/youtube/channel/UCXuqSBlHAE6Xw-yeJA0Tunw/shorts`);
    const page = await first.json();
    expect(typeof page.continuation).toBe("string");

    const second = await request.get(
      `${API_BASE}/youtube/channel/UCXuqSBlHAE6Xw-yeJA0Tunw/shorts?continuation=${encodeURIComponent(page.continuation)}`,
    );
    expect(second.status()).toBe(200);
    const next = await second.json();
    expect(next.items.length).toBeGreaterThan(0);

    const seen = new Set(page.items.map((item: any) => item.id));
    expect(next.items.every((item: any) => !seen.has(item.id))).toBe(true);
  });

  test("channel shorts reject an unknown cursor", async ({ request }) => {
    const res = await request.get(
      `${API_BASE}/youtube/channel/UCXuqSBlHAE6Xw-yeJA0Tunw/shorts?continuation=nope`,
    );
    expect(res.status()).toBe(410);
  });

  test("channel playlists return cards with counts", async ({ request }) => {
    const res = await request.get(`${API_BASE}/youtube/channel/UCXuqSBlHAE6Xw-yeJA0Tunw/playlists`);
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body.items.length).toBeGreaterThan(0);

    const [first] = body.items;
    expect(first.id).toMatch(/^(PL|UU|OL|FL|LL)[\w-]+$/);
    expect(first.title.length).toBeGreaterThan(0);
    expect(first.videoCount).toBeGreaterThan(0);
    expect(first.thumbnails.length).toBeGreaterThan(0);
    // The page's channel is not in the lockup, so it comes from the browse call.
    expect(first.channel.id).toBe("UCXuqSBlHAE6Xw-yeJA0Tunw");
  });

  test("channel playlists page through a continuation", async ({ request }) => {
    const first = await request.get(
      `${API_BASE}/youtube/channel/UCXuqSBlHAE6Xw-yeJA0Tunw/playlists`,
    );
    const page = await first.json();
    expect(typeof page.continuation).toBe("string");

    const second = await request.get(
      `${API_BASE}/youtube/channel/UCXuqSBlHAE6Xw-yeJA0Tunw/playlists?continuation=${encodeURIComponent(page.continuation)}`,
    );
    expect(second.status()).toBe(200);
    const next = await second.json();
    expect(next.items.length).toBeGreaterThan(0);

    const seen = new Set(page.items.map((item: any) => item.id));
    expect(next.items.every((item: any) => !seen.has(item.id))).toBe(true);
    expect(next.items[0].channel.id).toBe("UCXuqSBlHAE6Xw-yeJA0Tunw");
  });

  test("channel playlists reject an unknown cursor", async ({ request }) => {
    const res = await request.get(
      `${API_BASE}/youtube/channel/UCXuqSBlHAE6Xw-yeJA0Tunw/playlists?continuation=nope`,
    );
    expect(res.status()).toBe(410);
  });

  test("playlist returns its header and videos", async ({ request }) => {
    const res = await request.get(`${API_BASE}/youtube/playlist/PLPXG0FHDlqWU`);
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body.playlist).toHaveProperty("id", "PLPXG0FHDlqWU");
    expect(body.playlist.title.length).toBeGreaterThan(0);
    expect(body.playlist.channel.id).toMatch(/^UC[\w-]+$/);
    expect(body.playlist.videoCount).toBe(body.items.length);
    expect(body.estimatedResults).toBe(body.playlist.videoCount);

    const [first] = body.items;
    expect(first.id).toMatch(/^[\w-]{11}$/);
    expect(first.title.length).toBeGreaterThan(0);
    expect(first.duration).toBeGreaterThan(0);
  });

  test("playlist continuation keeps the header", async ({ request }) => {
    const first = await request.get(
      `${API_BASE}/youtube/playlist/PL8mG-RkN2uTyhr1Wjms1wAsWs_7yhlKmY`,
    );
    const page = await first.json();
    test.skip(typeof page.continuation !== "string", "playlist fits on one page");

    const second = await request.get(
      `${API_BASE}/youtube/playlist/PL8mG-RkN2uTyhr1Wjms1wAsWs_7yhlKmY?continuation=${encodeURIComponent(page.continuation)}`,
    );
    expect(second.status()).toBe(200);
    const next = await second.json();
    expect(next.items.length).toBeGreaterThan(0);
    // Continuation responses have no header of their own; the cursor carries it.
    expect(next.playlist.id).toBe(page.playlist.id);
    expect(next.playlist.videoCount).toBe(page.playlist.videoCount);
    expect(next.estimatedResults).toBe(page.estimatedResults);

    const seen = new Set(page.items.map((item: any) => item.id));
    expect(next.items.every((item: any) => !seen.has(item.id))).toBe(true);
  });

  test("playlist rejects a malformed id", async ({ request }) => {
    const res = await request.get(`${API_BASE}/youtube/playlist/short`);
    expect(res.status()).toBe(400);
  });

  test("playlist rejects an unknown cursor", async ({ request }) => {
    const res = await request.get(`${API_BASE}/youtube/playlist/PLPXG0FHDlqWU?continuation=nope`);
    expect(res.status()).toBe(410);
  });

  test("video info returns 404 for invalid id", async ({ request }) => {
    const res = await request.get(`${API_BASE}/youtube/video/zzzzzzzzzzz`);
    expect(res.status()).toBe(404);
  });

  test("streaming config returns SABR data", async ({ request }) => {
    const res = await request.get(`${API_BASE}/youtube/streaming/J2aJlb-bmuM`);
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body).toHaveProperty("serverAbrUrl");
    expect(body).toHaveProperty("ustreamerConfig");
    expect(body).toHaveProperty("clientInfo");
    expect(body.serverAbrUrl.length).toBeGreaterThan(0);
  });

  test("po token endpoint mints a video-bound token", async ({ request }) => {
    const res = await request.get(`${API_BASE}/youtube/po-token/J2aJlb-bmuM`);
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(typeof body.token).toBe("string");
    // WebPO tokens are ~90 bytes; base64 makes that 120+ characters.
    expect(body.token.length).toBeGreaterThan(100);
    expect(body.token).toMatch(/^[\w+/=-]+$/);
  });

  test.skip("manifest endpoint returns DASH XML", async ({ request }) => {
    const res = await request.get(`${API_BASE}/youtube/manifest/J2aJlb-bmuM.mpd`);
    expect(res.status()).toBe(200);
    const body = await res.text();
    expect(body).toContain("<MPD");
  });
});
