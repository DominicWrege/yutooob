import { expect, test } from "@playwright/test";

import { normalizeFeedVideo } from "../packages/backend/src/lib/normalize";

/**
 * A playlist that mixes in Shorts lists those rows as `ShortsLockupView`s. None
 * of the fields a video renderer carries exist there — the id is on the tap
 * endpoint, the title and view count in the overlay, the picture in the portrait
 * thumbnail — so they used to normalise into cards with no id, title, thumbnail
 * or view count.
 */
const SHORTS_NODE = {
  type: "ShortsLockupView",
  entity_id: "D0A0EF93DCE5742B",
  accessibility_text: "Seimeisei Syndrome calls me an idiot :(, 150 thousand views - play Short",
  thumbnail: [],
  thumbnail_view_model: {
    type: "ThumbnailView",
    image: [
      { url: "https://i.ytimg.com/vi/dj9NeYLnBD8/oar2.jpg", width: 405, height: 720 },
      { url: "https://i.ytimg.com/vi/dj9NeYLnBD8/oar1.jpg", width: 405, height: 608 },
    ],
    overlays: [],
  },
  on_tap_endpoint: {
    type: "NavigationEndpoint",
    name: "reelWatchEndpoint",
    payload: { videoId: "dj9NeYLnBD8", playlistId: "PLaN19gIKi5ZpDWiZguFseUebmEtLuOmto" },
  },
  overlay_metadata: {
    primary_text: "Seimeisei Syndrome calls me an idiot :(",
    secondary_text: "150K views",
  },
};

const CHANNEL = {
  id: "UCV4ggxLd_Vz-I-ePGSKfFog",
  name: "Camellia Official",
  handle: null,
  thumbnails: [],
};

test("a short in a playlist becomes an ordinary video card", () => {
  const video = normalizeFeedVideo(SHORTS_NODE, CHANNEL);

  expect(video.id).toBe("dj9NeYLnBD8");
  expect(video.title).toBe("Seimeisei Syndrome calls me an idiot :(");
  expect(video.viewCount).toBe(150_000);
  expect(video.thumbnails.map((thumbnail) => thumbnail.url)).toEqual([
    "https://i.ytimg.com/vi/dj9NeYLnBD8/oar2.jpg",
    "https://i.ytimg.com/vi/dj9NeYLnBD8/oar1.jpg",
  ]);
  expect(video.channel).toEqual(CHANNEL);
  expect(video.duration).toBe(0);
});
