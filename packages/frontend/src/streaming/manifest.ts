interface SabrFormat {
  itag: number;
  mimeType: string;
  bitrate: number;
  width: number | null;
  height: number | null;
  audioChannels: number | null;
  audioSampleRate: number | null;
}

/**
 * Generates a minimal DASH manifest so Shaka Player can initialise its
 * streaming engine. The actual segment data comes from SABR interceptors.
 * The manifest only needs correct MIME types, codecs, and bandwidths.
 */
export function createPlaceholderManifest(formats: SabrFormat[]): string {
  const videoFormats = formats.filter((f) => f.mimeType.includes("video"));
  const audioFormats = formats.filter((f) => f.mimeType.includes("audio"));

  const adaptationSets: string[] = [];

  if (videoFormats.length > 0) {
    const reps = videoFormats
      .map(
        (f) => `
        <Representation id="${f.itag}" bandwidth="${f.bitrate}" width="${f.width ?? 1920}" height="${f.height ?? 1080}" codecs="avc1.4d401e" mimeType="${f.mimeType}">
          <BaseURL>sabr:</BaseURL>
        </Representation>`,
      )
      .join("\n");

    adaptationSets.push(`
      <AdaptationSet contentType="video" mimeType="${videoFormats[0].mimeType}" startWithSAP="1" segmentAlignment="true">
        ${reps}
      </AdaptationSet>`);
  }

  if (audioFormats.length > 0) {
    const reps = audioFormats
      .map(
        (f) => `
        <Representation id="${f.itag}" bandwidth="${f.bitrate}" audioSamplingRate="${f.audioSampleRate ?? 44100}" codecs="mp4a.40.2" mimeType="${f.mimeType}">
          <AudioChannelConfiguration schemeIdUri="urn:mpeg:dash:23003:3:audio_channel_configuration:2011" value="${f.audioChannels ?? 2}" />
          <BaseURL>sabr:</BaseURL>
        </Representation>`,
      )
      .join("\n");

    adaptationSets.push(`
      <AdaptationSet contentType="audio" mimeType="${audioFormats[0].mimeType}" startWithSAP="1" segmentAlignment="true">
        ${reps}
      </AdaptationSet>`);
  }

  return `<?xml version="1.0" encoding="UTF-8"?>
<MPD xmlns="urn:mpeg:dash:schema:mpd:2011" minBufferTime="PT1.500S" profiles="urn:mpeg:dash:profile:isoff-on-demand:2011" type="static" mediaPresentationDuration="PT600S">
  <Period duration="PT600S">
    ${adaptationSets.join("\n")}
  </Period>
</MPD>`;
}
