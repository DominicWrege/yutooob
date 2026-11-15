import { expect, test } from "@playwright/test";
import type { MediaHeader } from "googlevideo/protos";
import { createSegmentCacheKey, createSegmentCacheKeyFromMetadata } from "googlevideo/utils";

import {
  selectSabrSegment,
  type SabrSegment,
} from "../packages/frontend/src/streaming/sabrSegments";

/**
 * These are the rules that keep SABR's multi-segment responses from corrupting
 * playback. A response can carry an init/index prefix and several media
 * segments; the player adapter has to hand Shaka exactly the segment it asked
 * for and keep everything else for the cache.
 */

const FORMAT = { itag: 140, xtags: "", contentLength: "500", mimeType: "audio/mp4" };

function bytes(length: number): Uint8Array {
  return Uint8Array.from({ length }, (_, index) => index & 0xff);
}

function header(init: boolean, start: number, length: number): MediaHeader {
  return {
    itag: 140,
    xtags: "",
    isInitializationSegment: init,
    segmentByteRangeStart: String(start),
    segmentLengthBytes: String(length),
    segmentNum: 1,
  } as MediaHeader;
}

function segment(init: boolean, start: number, length: number): SabrSegment {
  return { data: bytes(length), mediaHeader: header(init, start, length) };
}

test("a media request gets the media segment covering its range", () => {
  const first = segment(false, 1000, 500);
  const second = segment(false, 1500, 500);

  const selection = selectSabrSegment(
    { byteRange: { start: 1000, end: 1499 } },
    [first, second],
  );

  expect(selection.data).toBe(first.data);
  expect(selection.extras).toEqual([second]);
});

test("an init prefix is not handed to a media request", () => {
  // The response carries the init segment first; returning it as media makes
  // Shaka append `ftyp`/`moov` where it expects `moof`/`mdat`.
  const init = segment(true, 0, 500);
  const media = segment(false, 500, 400);

  const selection = selectSabrSegment({ byteRange: { start: 500, end: 899 } }, [init, media]);

  expect(selection.data).toBe(media.data);
  expect(selection.extras).toEqual([init]);
});

test("an index request gets the previously sliced init prefix", () => {
  // Both `init_range` and `index_range` requests ask for a slice of the stream
  // prefix, which SABR delivers as one initialization segment. The UMP
  // processor already sliced the requested range, so it is returned unchanged.
  const init = segment(true, 0, 1000);
  const sliced = { ...init, data: init.data!.slice(700, 900) };

  const selection = selectSabrSegment({ isInit: true, byteRange: { start: 700, end: 899 } }, [
    sliced,
  ]);

  expect(selection.data).toHaveLength(200);
  expect(Array.from(selection.data!)).toEqual(Array.from(init.data!.slice(700, 900)));
  expect(selection.extras).toHaveLength(0);
});

test("media bytes are never sliced for an index request", () => {
  // Regression guard for Shaka error 3004 (MP4_SIDX_WRONG_BOX_TYPE): slicing a
  // media segment with the index range hands the MP4 index parser garbage.
  const media = segment(false, 700, 2000);

  const selection = selectSabrSegment({ isInit: true, byteRange: { start: 700, end: 1899 } }, [
    media,
  ]);

  expect(selection.data).toBeUndefined();
  expect(selection.extras).toEqual([media]);
});

test("a prefix shorter than the requested range does not answer it", () => {
  // The header says the prefix ends before the requested range starts, so no
  // slice of it can contain the index Shaka asked for.
  const shortInit = segment(true, 0, 600);
  const sliced = { ...shortInit, data: shortInit.data!.slice(0, 600) };

  const selection = selectSabrSegment({ isInit: true, byteRange: { start: 700, end: 1200 } }, [
    sliced,
  ]);

  expect(selection.data).toBeUndefined();
  expect(selection.extras).toEqual([sliced]);
});

test("a truncated slice does not answer an index request", () => {
  const init = segment(true, 0, 1000);
  const truncated = { ...init, data: init.data!.slice(700, 800) };

  const selection = selectSabrSegment({ isInit: true, byteRange: { start: 700, end: 899 } }, [
    truncated,
  ]);

  expect(selection.data).toBeUndefined();
  expect(selection.extras).toEqual([truncated]);
});

test("a segment for another byte range is kept but not delivered", () => {
  const later = segment(false, 2000, 500);

  const selection = selectSabrSegment({ byteRange: { start: 1000, end: 1499 } }, [later]);

  expect(selection.data).toBeUndefined();
  expect(selection.extras).toEqual([later]);
});

test("without a byte range the first segment is the answer", () => {
  const first = segment(false, 0, 100);
  const second = segment(false, 100, 100);

  const selection = selectSabrSegment({}, [first, second]);

  expect(selection.data).toBe(first.data);
  expect(selection.extras).toEqual([second]);
});

test("cached extras are found by the next request's byte range", () => {
  // The adapter stores extras under the header's own byte range and looks them
  // up under the request's range; both spellings have to produce the same key.
  const extra = segment(false, 1500, 500);
  const storedKey = createSegmentCacheKey(extra.mediaHeader!, FORMAT as never);
  const requestKey = createSegmentCacheKeyFromMetadata({
    format: FORMAT as never,
    isInit: false,
    byteRange: { start: 1500, end: 1999 },
    timestamp: Date.now(),
  });

  expect(requestKey).toBe(storedKey);
});
