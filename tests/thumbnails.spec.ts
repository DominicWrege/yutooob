import { expect, test } from "@playwright/test";

import {
  largestThumbnail,
  onThumbnailError,
  playlistThumbnail,
  videoThumbnail,
  videoThumbnailFallback,
} from "../packages/frontend/src/lib/thumbnail";

test("the largest stored thumbnail is picked regardless of array order", () => {
  const thumbnails = [
    { url: "https://i.ytimg.com/vi/test/mqdefault.jpg", width: 320, height: 180 },
    { url: "https://i.ytimg.com/vi/test/maxresdefault.jpg", width: 1920, height: 1080 },
    { url: "https://i.ytimg.com/vi/test/hqdefault.jpg", width: 480, height: 360 },
  ];

  expect(largestThumbnail(thumbnails)).toBe("https://i.ytimg.com/vi/test/maxresdefault.jpg");
  expect(largestThumbnail([...thumbnails].reverse())).toBe(
    "https://i.ytimg.com/vi/test/maxresdefault.jpg",
  );
  expect(largestThumbnail([])).toBe("");
});

test("video cards use the maxres still with a usable fallback", () => {
  const small = {
    url: "https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg?sqp=small",
    width: 168,
    height: 94,
  };
  const video = { id: "dQw4w9WgXcQ", thumbnails: [small] };

  expect(videoThumbnail(video)).toBe("https://i.ytimg.com/vi/dQw4w9WgXcQ/maxresdefault.jpg");
  expect(videoThumbnailFallback(video)).toBe(small.url);
  expect(videoThumbnailFallback({ id: "dQw4w9WgXcQ", thumbnails: [] })).toBe(
    "https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg",
  );
});

test("playlist covers are upgraded from their video id, custom images are kept", () => {
  const cover = [
    {
      url: "https://i.ytimg.com/vi/Vt-iCfowxfI/hqdefault.jpg?sqp=playlist",
      width: 336,
      height: 188,
    },
    { url: "https://i.ytimg.com/vi/Vt-iCfowxfI/mqdefault.jpg", width: 168, height: 94 },
  ];

  expect(playlistThumbnail(cover)).toBe("https://i.ytimg.com/vi/Vt-iCfowxfI/maxresdefault.jpg");
  expect(
    playlistThumbnail([{ url: "https://example.test/custom.jpg", width: 800, height: 450 }]),
  ).toBe("https://example.test/custom.jpg");
});

test("a broken high-resolution thumbnail retries once with the fallback", () => {
  const image = {
    dataset: {} as Record<string, string>,
    src: "https://i.ytimg.com/vi/dQw4w9WgXcQ/maxresdefault.jpg",
  };
  const event = { currentTarget: image } as unknown as Event;

  onThumbnailError(event, "https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg");
  expect(image.src).toBe("https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg");

  image.src = "https://i.ytimg.com/vi/dQw4w9WgXcQ/maxresdefault.jpg";
  onThumbnailError(event, "https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg");
  expect(image.src).toBe("https://i.ytimg.com/vi/dQw4w9WgXcQ/maxresdefault.jpg");
});
