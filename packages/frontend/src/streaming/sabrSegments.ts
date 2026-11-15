import type { MediaHeader } from "googlevideo/protos";

/**
 * One complete segment recovered from a SABR/UMP response, together with the
 * media header the server attached to it.
 */
export interface SabrSegment {
  data?: Uint8Array;
  mediaHeader?: MediaHeader;
}

/** What the player asked for when it issued the request that produced a response. */
export interface SabrSegmentRequest {
  /** Byte range the player asked for, if any. */
  byteRange?: { start: number; end: number };
  /** Init and index requests both ask for a slice of the stream prefix. */
  isInit?: boolean;
}

export interface SabrSegmentSelection {
  /** Bytes the player asked for, when the response carried them. */
  data?: Uint8Array;
  /** Header of the segment those bytes came from, for the playback report. */
  mediaHeader?: MediaHeader;
  /** Segments the player did not ask for; they belong in the segment cache. */
  extras: SabrSegment[];
}

/** Media headers carry byte counts as decimal strings. */
function toNumber(value: string | number | undefined): number | undefined {
  if (value === undefined) return undefined;
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

/** Whether a segment's byte range covers the requested range. */
function covers(mediaHeader: MediaHeader, byteRange: { start: number; end: number }): boolean {
  const start = toNumber(mediaHeader.segmentByteRangeStart);
  const length = toNumber(mediaHeader.segmentLengthBytes);

  if (start === undefined || length === undefined) return false;
  return start <= byteRange.start && byteRange.end < start + length;
}

/**
 * Pick the segment a request asked for out of everything a response carried.
 *
 * SABR answers do not map one to one onto player requests: the server fills its
 * readahead budget, so a single response can carry the init/index prefix and
 * several media segments. Handing the wrong one to Shaka corrupts playback — an
 * init prefix where media is expected, or media bytes sliced with an index
 * range, which Shaka reports as `MP4_SIDX_WRONG_BOX_TYPE` (error 3004).
 *
 * Everything that is not the requested segment comes back as an extra so it can
 * be cached instead of dropped: the streaming server treats those segments as
 * already delivered and answers later requests for them with a policy-only
 * response that carries no media at all.
 */
export function selectSabrSegment(
  request: SabrSegmentRequest,
  segments: SabrSegment[],
): SabrSegmentSelection {
  const candidates = segments.filter((segment) => !!segment.data?.byteLength);
  const extras = [...candidates];

  const take = (index: number): SabrSegmentSelection => {
    const [chosen] = extras.splice(index, 1);
    return { data: chosen.data, mediaHeader: chosen.mediaHeader, extras };
  };

  const { byteRange } = request;

  // Without a byte range there is no slice to match; the first segment with
  // data is the best answer available.
  if (!byteRange) {
    return candidates.length > 0 ? take(0) : { extras };
  }

  // Init and index requests both ask for a slice of the stream prefix, which
  // SABR delivers as one "initialization" segment (it also carries the sidx).
  // The UMP processor has already sliced the requested range out of it, so the
  // bytes are returned as they are; only the header is checked, which is what
  // keeps a media segment from reaching the MP4 index parser (Shaka error 3004).
  if (request.isInit) {
    const index = candidates.findIndex((segment) => {
      const header = segment.mediaHeader;
      if (!header?.isInitializationSegment || !covers(header, byteRange)) return false;
      const sliceLength = byteRange.end - byteRange.start + 1;
      return (segment.data?.byteLength ?? 0) >= sliceLength;
    });
    return index >= 0 ? take(index) : { extras };
  }

  // A media request needs a media segment that covers the requested range.
  // Anything else is a mismatch, not an answer: returning it would leave a hole
  // in the buffer while Shaka believes the segment was fetched.
  const matches = (segment: SabrSegment) => {
    const header = segment.mediaHeader;
    return !!header && !header.isInitializationSegment && covers(header, byteRange);
  };
  const exact = candidates.findIndex(
    (segment) =>
      matches(segment) && toNumber(segment.mediaHeader!.segmentByteRangeStart) === byteRange.start,
  );
  const index = exact >= 0 ? exact : candidates.findIndex(matches);

  return index >= 0 ? take(index) : { extras };
}
