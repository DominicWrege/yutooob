import { expect, test } from "@playwright/test";
import { MediaHeader, UMPPartId } from "googlevideo/protos";
import { SabrUmpProcessor } from "googlevideo/sabr-streaming-adapter";

/**
 * A SABR response can carry several complete segments in one network chunk. The
 * player obtains a format's segment index by issuing an "init" request: the
 * answer starts with the init segment (which carries the `sidx`/`Cues` index)
 * and can be followed by media segments.
 *
 * If the UMP processor keeps the *last* terminal result of a chunk instead of
 * the first, an init request hands Shaka media bytes where it expects the
 * segment index, and playback dies with `MP4_SIDX_WRONG_BOX_TYPE` (Shaka error
 * 3004). That makes the failure depend on network chunking, which is why it
 * shows up in the middle of videos or after seeking far.
 *
 * Regression guard for LuanRT/googlevideo#69.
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

function segment(headerId: number, payload: number[], isInit: boolean): number[] {
  const header = MediaHeader.encode({
    headerId,
    itag: 140,
    xtags: "",
    isInitializationSegment: isInit,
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
const mediaSegment = segment(2, MEDIA_BYTES, false);

test("a chunk holding an init segment and media keeps the init segment", async () => {
  const processor = makeProcessor();
  // Both segments arrive in the same network chunk, init first.
  const result = await processor.processChunk(new Uint8Array([...initSegment, ...mediaSegment]));

  expect(result).toBeDefined();
  expect(Array.from(result!.data!)).toEqual(INIT_BYTES);
});

test("splitting the same bytes into two chunks yields the same first result", async () => {
  const processor = makeProcessor();
  const first = await processor.processChunk(new Uint8Array(initSegment));
  const second = await processor.processChunk(new Uint8Array(mediaSegment));

  expect(Array.from(first!.data!)).toEqual(INIT_BYTES);
  expect(Array.from(second!.data!)).toEqual(MEDIA_BYTES);
});
