import { expect, test } from "@playwright/test";

import {
  normalizeChannel,
  normalizeComment,
  normalizeFeedPlaylist,
  normalizeFeedVideo,
  normalizeVideoDetails,
} from "../packages/backend/src/lib/normalize";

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

test("a short falls back to its accessibility text for the view count", () => {
  const video = normalizeFeedVideo(
    {
      ...SHORTS_NODE,
      accessibility_text: "Seimeisei Syndrome calls me an idiot :(, 1.3 million views - play Short",
      overlay_metadata: { primary_text: "Seimeisei Syndrome calls me an idiot :(" },
    },
    CHANNEL,
  );

  expect(video.viewCount).toBe(1_300_000);
});

test("HTML character references in channel and video text are decoded", () => {
  const channel = normalizeChannel({
    metadata: {
      external_id: "UCtest",
      title: "&#x30CA;&#x30CA;&#x30F2;&#x30A2;&#x30AB;&#x30EA; OFFICIAL",
      description: "A &amp; B &#x266A;",
    },
  });
  expect(channel.name).toBe("ナナヲアカリ OFFICIAL");
  expect(channel.description).toBe("A & B ♪");

  const video = normalizeFeedVideo({
    id: "J2aJlb-bmuM",
    title: "&#x65E5;&#x672C;&#x8A9E; &amp; more",
    author: { id: "UCtest", name: "&#x30CA;&#x30CA;&#x30F2;&#x30A2;&#x30AB;&#x30EA;" },
    thumbnails: [],
  });
  expect(video.title).toBe("日本語 & more");
  expect(video.channel.name).toBe("ナナヲアカリ");
});

test("HTML character references in playlist and comment text are decoded", () => {
  const playlist = normalizeFeedPlaylist(
    {
      type: "LockupView",
      content_id: "PLtest",
      metadata: { title: { toString: () => "&#x65E5;&#x7A0B; &amp; list" } },
    },
    CHANNEL,
  );
  expect(playlist.title).toBe("日程 & list");

  const comment = normalizeComment({
    comment: {
      comment_id: "c1",
      author: { name: "&#x30CA; &#x30CA;" },
      content: { toString: () => "&quot;&#x3042;&#x3044;&quot; &lt;3" },
    },
  });
  expect(comment?.author.name).toBe("ナ ナ");
  expect(comment?.content).toBe('"あい" <3');
});

test("video chapters gain ends and use their largest still", () => {
  const details = normalizeVideoDetails({
    basic_info: { id: "aircAruvnKk", title: "Neural networks", duration: 1_120 },
    player_overlays: {
      decorated_player_bar: {
        player_bar: {
          markers_map: [
            { marker_key: "QUIZ_MARKERS", value: {} },
            {
              marker_key: "DESCRIPTION_CHAPTERS",
              value: {
                chapters: [
                  {
                    title: { toString: () => "Introduction &amp; overview" },
                    time_range_start_millis: 0,
                    thumbnail: [
                      { url: "small.jpg", width: 168, height: 94 },
                      { url: "large.jpg", width: 336, height: 188 },
                    ],
                  },
                  {
                    title: { toString: () => "Second" },
                    time_range_start_millis: 67_000,
                    thumbnail: [],
                  },
                  {
                    title: { toString: () => "Third" },
                    time_range_start_millis: 162_000,
                  },
                ],
              },
            },
          ],
        },
      },
    },
  });

  expect(details.chapters).toEqual([
    {
      title: "Introduction & overview",
      start: 0,
      end: 67,
      thumbnail: { url: "large.jpg", width: 336, height: 188 },
    },
    {
      title: "Second",
      start: 67,
      end: 162,
      thumbnail: null,
    },
    {
      title: "Third",
      start: 162,
      end: 1_120,
      thumbnail: null,
    },
  ]);
});

test("video details without a chapter marker have no chapters", () => {
  const details = normalizeVideoDetails({
    basic_info: { id: "dQw4w9WgXcQ", title: "No chapters", duration: 213 },
    player_overlays: {
      decorated_player_bar: {
        player_bar: { markers_map: [{ marker_key: "QUIZ_MARKERS", value: {} }] },
      },
    },
  });

  expect(details.chapters).toEqual([]);
});

test("watch-page metadata keeps the player's singular thumbnail list", () => {
  const details = normalizeVideoDetails({
    basic_info: {
      id: "dQw4w9WgXcQ",
      title: "Rick Astley",
      duration: 213,
      thumbnail: [
        {
          url: "https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg",
          width: 480,
          height: 360,
        },
      ],
    },
  });

  expect(details.thumbnails).toEqual([
    {
      url: "https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg",
      width: 480,
      height: 360,
    },
  ]);
});
