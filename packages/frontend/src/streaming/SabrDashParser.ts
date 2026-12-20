import shaka from "shaka-player/dist/shaka-player.compiled";

const SABR_DASH = "application/x-sabr-dash+xml";
const PROBE_CONCURRENCY = 6;

type Stream = shaka.extern.Stream;

function decodingConfig(stream: Stream): MediaDecodingConfiguration {
  // Match Shaka's VP9 default when the manifest omits the profile and level.
  const codec = stream.codecs === "vp9" ? "vp09.00.41.08" : stream.codecs;
  const contentType = shaka.util.MimeUtils.getFullType(stream.mimeType, codec);
  const bitrate = stream.bandwidth || 1;
  if (stream.type === "audio") {
    return {
      type: "media-source",
      audio: {
        contentType,
        bitrate,
        channels: String(stream.channelsCount || 2),
        samplerate: stream.audioSamplingRate || 1,
        spatialRendering: stream.spatialAudio,
      },
    };
  }
  return {
    type: "media-source",
    video: {
      contentType,
      bitrate,
      width: stream.width || 64,
      height: stream.height || 64,
      framerate: stream.frameRate || 30,
      colorGamut: stream.colorGamut === "srgb" ? "srgb" : undefined,
    },
  };
}

function canProbeSeparately(stream: Stream): boolean {
  return (
    !stream.encrypted &&
    !stream.drmInfos.length &&
    stream.fullMimeTypes.size === 1 &&
    !stream.codecs.includes(",") &&
    (!stream.hdr || stream.hdr === "SDR") &&
    (!stream.colorGamut || stream.colorGamut === "srgb")
  );
}

// Shaka normally probes every audio/video pair in series. Clear SABR tracks
// use separate SourceBuffers, so one probe per stream suffices.
export async function probeStreams(variants: shaka.extern.Variant[]): Promise<void> {
  const streams = new Set<Stream>();
  for (const { audio, video } of variants) {
    if (!audio || !video) return;
    streams.add(audio);
    streams.add(video);
  }
  const pending = [...streams];
  if (!pending.every(canProbeSeparately)) return;

  const results = new Map<Stream, MediaCapabilitiesDecodingInfo>();
  try {
    for (let i = 0; i < pending.length; i += PROBE_CONCURRENCY) {
      await Promise.all(
        pending.slice(i, i + PROBE_CONCURRENCY).map(async (stream) => {
          const info = await navigator.mediaCapabilities.decodingInfo(decodingConfig(stream));
          results.set(stream, info);
        }),
      );
    }
  } catch {
    // Shaka skips its own checks if even one variant already has results.
    return;
  }

  for (const variant of variants) {
    const audio = results.get(variant.audio!)!;
    const video = results.get(variant.video!)!;
    variant.decodingInfos.push({
      supported: audio.supported && video.supported,
      smooth: audio.smooth && video.smooth,
      powerEfficient: audio.powerEfficient && video.powerEfficient,
      keySystemAccess: null,
    });
  }
}

class SabrDashParser extends shaka.dash.DashParser {
  override async start(uri: string, playerInterface: shaka.extern.ManifestParser.PlayerInterface) {
    const manifest: shaka.extern.Manifest = await super.start(uri, playerInterface);
    await probeStreams(manifest.variants);
    return manifest;
  }
}

export function sabrManifestType(): string {
  if (!navigator.userAgent.includes("Firefox") || !navigator.mediaCapabilities?.decodingInfo) {
    return "application/dash+xml";
  }
  shaka.media.ManifestParser.registerParserByMime(SABR_DASH, () => new SabrDashParser());
  return SABR_DASH;
}
