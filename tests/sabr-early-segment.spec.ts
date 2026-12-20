import { expect, test } from "@playwright/test";
import { INIT, MEDIA_A, MEDIA_B, segment, setupSabr } from "./support/sabr";

const CHUNK_DELAY_MS = 250;

test("the requested segment is answered before the rest of the response arrives", async ({
  page,
}) => {
  const sabr = await setupSabr(page);
  const result = await sabr.evaluate(
    async ({ adapter, mockFetch, send, elapsed, fetchedAt }, { chunks, delayMs }) => {
      mockFetch(
        () =>
          new ReadableStream<Uint8Array>({
            async start(controller) {
              for (const chunk of chunks) {
                await new Promise((resolve) => setTimeout(resolve, delayMs));
                controller.enqueue(new Uint8Array(chunk));
              }
              controller.close();
            },
          }),
      );
      const interceptorCalls: number[] = [];
      adapter.responseInterceptor = async () => {
        interceptorCalls.push(elapsed());
      };

      // Shaka asks for the init and index ranges of a format at the same time.
      const [init, index] = await Promise.all([send(true, 0, 11), send(true, 12, 23)]);
      const mediaA = await send(false, 24, 63);
      const mediaB = await send(false, 64, 103);
      await new Promise((resolve) => setTimeout(resolve, delayMs));

      return { init, index, mediaA, mediaB, fetches: fetchedAt.length, interceptorCalls };
    },
    {
      chunks: [
        segment(1, INIT, true, 0),
        segment(2, MEDIA_A, false, 24),
        segment(3, MEDIA_B, false, 64),
      ],
      delayMs: CHUNK_DELAY_MS,
    },
  );

  expect(result.init.bytes).toEqual(INIT.slice(0, 12));
  expect(result.index.bytes).toEqual(INIT.slice(12));
  expect(result.mediaA.bytes).toEqual(MEDIA_A);
  expect(result.mediaB.bytes).toEqual(MEDIA_B);

  // Each answer arrives with its own chunk, not after the last one.
  expect(result.init.at).toBeLessThan(2 * CHUNK_DELAY_MS);
  expect(result.index.at).toBeLessThan(2 * CHUNK_DELAY_MS);
  expect(result.mediaA.at).toBeLessThan(3 * CHUNK_DELAY_MS);
  expect(result.mediaB.at).toBeGreaterThanOrEqual(3 * CHUNK_DELAY_MS - 20);

  // The index request and both media requests were served by the one response.
  expect(result.fetches).toBe(1);

  // The SABR adapter saw the response once, after it was read to the end.
  expect(result.interceptorCalls).toHaveLength(1);
  expect(result.interceptorCalls[0]).toBeGreaterThanOrEqual(3 * CHUNK_DELAY_MS - 20);
});
