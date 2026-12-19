import { expect, test } from "@playwright/test";

test("SABR checks each clear stream once and retains every supported combination", async ({
  page,
  browserName,
}) => {
  await page.goto("/favicon.svg");
  const result = await page.evaluate(async () => {
    const modulePath = "/src/streaming/SabrDashParser.ts";
    const { probeStreams, sabrManifestType } = await import(modulePath);
    const streams = (type: string, length: number) =>
      Array.from({ length }, (_, index) => ({
        type,
        mimeType: type + "/webm",
        codecs: type === "video" ? "vp9" : "opus",
        bandwidth: index + 1,
        fullMimeTypes: new Set([type + "/webm"]),
        drmInfos: [],
        hdr: type === "video" ? "SDR" : undefined,
        colorGamut: type === "video" ? "srgb" : undefined,
        encrypted: false,
      }));
    const videos = streams("video", 24);
    const audios = streams("audio", 12);
    const variants = videos.flatMap((video) =>
      audios.map((audio) => ({
        video,
        audio,
        decodingInfos: [] as MediaCapabilitiesDecodingInfo[],
      })),
    );

    let calls = 0;
    let active = 0;
    let peak = 0;
    let reject = false;
    navigator.mediaCapabilities.decodingInfo = async ({ audio, video }) => {
      calls++;
      peak = Math.max(peak, ++active);
      await Promise.resolve();
      active--;
      if (reject && video?.bitrate === 24) throw new Error("decoder unavailable");
      return {
        supported: video?.bitrate !== 1 && audio?.bitrate !== 1,
        smooth: video?.bitrate !== 2,
        powerEfficient: audio?.bitrate !== 2,
        keySystemAccess: null,
      };
    };

    const mime = sabrManifestType();
    videos[0].encrypted = true;
    await probeStreams(variants);
    const encryptedCalls = calls;
    videos[0].encrypted = false;
    reject = true;
    await probeStreams(variants);
    const partial = variants.some((v) => v.decodingInfos.length);
    reject = false;
    calls = 0;
    await probeStreams(variants);
    const supported = variants.filter((v) => v.decodingInfos[0].supported);
    return {
      mime,
      encryptedCalls,
      partial,
      calls,
      peak,
      supported: supported.length,
      smooth: supported.filter((v) => v.decodingInfos[0].smooth).length,
      efficient: supported.filter((v) => v.decodingInfos[0].powerEfficient).length,
    };
  });
  expect(result).toEqual({
    mime: browserName === "firefox" ? "application/x-sabr-dash+xml" : "application/dash+xml",
    encryptedCalls: 0,
    partial: false,
    calls: 36,
    peak: 6,
    supported: 23 * 11,
    smooth: 22 * 11,
    efficient: 23 * 10,
  });
});
