import { createServer, type Server } from "node:http";
import { AddressInfo } from "node:net";

import { expect, test } from "@playwright/test";

import { fetchText } from "../packages/backend/src/lib/httpText";

/**
 * YouTube answers a browser user agent with roughly 17–19 KiB of response
 * headers (report-only CSP, `reporting-endpoints`, origin trials). Node's `http`
 * parser and undici both cap response headers at 16 KiB, so plain `fetch`
 * throws `Headers Overflow Error` before reading a byte — which is how PO token
 * minting broke: the watch page challenge could not be fetched, the SABR stream
 * went out unattested, and playback died at the server's cold-start budget.
 *
 * These tests pin the raised limit and the `fetch`-like behaviour around it.
 */

/** Comfortably past the 16 KiB undici/Node default. */
const OVERSIZED_HEADER_BYTES = 20 * 1024;

function startServer(handler: Parameters<typeof createServer>[1]): Promise<Server> {
  return new Promise((resolve) => {
    const server = createServer(handler);
    server.listen(0, "127.0.0.1", () => resolve(server));
  });
}

function baseUrl(server: Server): string {
  const { port } = server.address() as AddressInfo;
  return `http://127.0.0.1:${port}`;
}

test.describe("fetchText", () => {
  let server: Server;
  let url: string;

  test.beforeAll(async () => {
    server = await startServer((request, response) => {
      if (request.url === "/redirect") {
        response.writeHead(302, { location: "/page" });
        response.end();
        return;
      }

      // Two halves so the parser sees one oversized header block, the way
      // YouTube's watch page does.
      response.writeHead(200, {
        "content-type": "text/html",
        "x-half-a": "a".repeat(OVERSIZED_HEADER_BYTES / 2),
        "x-half-b": "b".repeat(OVERSIZED_HEADER_BYTES / 2),
      });
      response.end("<!doctype html><title>ok</title>");
    });
    url = baseUrl(server);
  });

  test.afterAll(async () => {
    await new Promise((resolve) => server.close(resolve));
  });

  test("plain fetch gives up on a page whose headers exceed 16 KiB", async () => {
    // Documents the failure this helper exists for; if Node ever raises its
    // default, this assertion is the thing to revisit, not the helper.
    await expect(fetch(url)).rejects.toThrow();
  });

  test("the page is readable with the raised header limit", async () => {
    const page = await fetchText(url);

    expect(page.status).toBe(200);
    expect(page.ok).toBe(true);
    expect(page.text).toContain("<title>ok</title>");
  });

  test("redirects are followed like fetch", async () => {
    const page = await fetchText(`${url}/redirect`);

    expect(page.status).toBe(200);
    expect(page.url).toBe(`${url}/page`);
    expect(page.text).toContain("<title>ok</title>");
  });

  test("a body larger than the budget is refused instead of buffered", async () => {
    await expect(fetchText(url, { maxBytes: 16 })).rejects.toThrow(/exceeds/);
  });
});
