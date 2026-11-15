import { expect, test } from "@playwright/test";
import { MediaHeader, UMPPartId } from "googlevideo/protos";
import { SabrUmpProcessor } from "googlevideo/sabr-streaming-adapter";

/**
 * A SABR response does not map one to one onto player requests: the server
 * fills its readahead budget, so one response can carry the init/index prefix
 * plus several media segments. The player adapter needs all of them — the one
 * it hands to Shaka and the ones it caches for the following requests.
 *
 * The processor therefore exposes every terminal part it saw through
 * `takeResults()`, each with the media header that describes it. Previously it
 * kept only one result, which meant either media bytes were returned for an
 * init/index request (Shaka error 3004, `MP4_SIDX_WRONG_BOX_TYPE`) or extra
 * segments were dropped even though the server will never send them again.
 */

const INIT_BYTES = [0, 0, 0, 8, 0x73, 0x69, 0x64, 0x78, 1, 1, 1, 1]; // "sidx" box
const MEDIA_BYTES = [0, 0, 0, 8, 0x6d, 0x6f, 0x6f, 0x66, 2, 2, 2, 2]; // "moof" box

function varint(value: number): number[] {
  if (value < 128) return [value];
  if (value < 16384) return [(value & 0x3f) | 0x80, value >> 6];
  return [(value & 0x1f) | 0xc0, (value >> 5) & 0xff, value >> 13];
}

function part(type: number, payload: number[]): number[] {
  return [...varint(type), ...varint(payload.length), ...payload];
}

function segment(
  headerId: number,
  payload: number[],
  init: boolean,
  segmentByteRangeStart = "0",
): number[] {
  const header = MediaHeader.encode({
    headerId,
    itag: 140,
    xtags: "",
    isInitializationSegment: init,
    segmentByteRangeStart,
    segmentLengthBytes: String(payload.length),
  }).finish();
  return [
    ...part(UMPPartId.MEDIA_HEADER, Array.from(header)),
    ...part(UMPPartId.MEDIA, [headerId, ...payload]),
    ...part(UMPPartId.MEDIA_END, [headerId]),
  ];
}

function makeProcessor(): SabrUmpProcessor {
  const requestMetadata = {
    format: { itag: 140, xtags: "", contentLength: "10", mimeType: "audio/mp4" },
    isSABR: true,
    isInit: true,
    byteRange: { start: 0, end: INIT_BYTES.length - 1 },
  };
  return new SabrUmpProcessor(requestMetadata as never, undefined);
}

const initSegment = segment(1, INIT_BYTES, true);
const mediaSegment = segment(2, MEDIA_BYTES, false, "12");

test("one chunk carrying several segments reports every one of them", async () => {
  const processor = makeProcessor();
  await processor.processChunk(new Uint8Array([...initSegment, ...mediaSegment]));

  const results = processor.takeResults();
  expect(results).toHaveLength(2);
  expect(Array.from(results[0].result.data!)).toEqual(INIT_BYTES);
  expect(results[0].mediaHeader?.isInitializationSegment).toBe(true);
  expect(Array.from(results[1].result.data!)).toEqual(MEDIA_BYTES);
  expect(results[1].mediaHeader?.isInitializationSegment).toBe(false);
  expect(results[1].mediaHeader?.segmentByteRangeStart).toBe("12");
});

test("terminal results are drained once", async () => {
  const processor = makeProcessor();
  await processor.processChunk(new Uint8Array([...initSegment, ...mediaSegment]));

  expect(processor.takeResults()).toHaveLength(2);
  expect(processor.takeResults()).toHaveLength(0);
});

test("splitting the same bytes into two chunks yields the same segments", async () => {
  const processor = makeProcessor();
  await processor.processChunk(new Uint8Array(initSegment));
  const first = processor.takeResults();
  await processor.processChunk(new Uint8Array(mediaSegment));
  const second = processor.takeResults();

  expect(Array.from(first[0].result.data!)).toEqual(INIT_BYTES);
  expect(Array.from(second[0].result.data!)).toEqual(MEDIA_BYTES);
});
