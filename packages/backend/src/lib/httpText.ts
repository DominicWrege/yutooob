import { request as httpRequest, type IncomingHttpHeaders } from "node:http";
import { request as httpsRequest } from "node:https";

/**
 * `fetch` for YouTube HTML pages, with the response header limit raised.
 *
 * YouTube answers a browser user agent with roughly 17–19 KiB of response
 * headers (a report-only content-security-policy and a connection-allowlist
 * `reporting-endpoints` value). Node's `http` parser (and undici) and Bun's
 * Node-compatible client start at 16 KiB, so the request fails with
 * `Headers Overflow Error` before a single byte of the page is read — which is
 * how PO token minting broke: the watch page challenge could not be fetched at
 * all, `getPoToken` returned null, and every SABR request went out unattested
 * (`streamProtectionStatus: 2`, then Shaka 3004 when the server answered an
 * index request with policy only).
 *
 * `http`/`https` take the limit per request, so this helper is a small `fetch`
 * that streams nothing and returns the body as text: the pages it is used for
 * (the watch page, the BotGuard interpreter, the Web Anti-Abuse API) are small
 * documents, not media.
 */

/**
 * Node's parser (and undici) and Bun's Node-compatible client default to
 * 16 KiB. YouTube exceeds that, so give the upstream room; the bound stays
 * finite so a hostile host cannot exhaust memory with headers.
 */
export const DEFAULT_MAX_RESPONSE_HEADERS = 64 * 1024;

/** No page this helper fetches is larger; a bigger answer is a broken one. */
const DEFAULT_MAX_BYTES = 8 * 1024 * 1024;

const DEFAULT_TIMEOUT_MS = 30_000;
const DEFAULT_MAX_REDIRECTS = 5;
const REDIRECT_CODES = new Set([301, 302, 303, 307, 308]);

export interface FetchTextOptions {
  method?: string;
  headers?: Record<string, string>;
  body?: string | Uint8Array;
  /** Response header budget; defaults to {@link DEFAULT_MAX_RESPONSE_HEADERS}. */
  maxHeaderSize?: number;
  /** Reject instead of buffering a body larger than this many bytes. */
  maxBytes?: number;
  /** Idle socket timeout. */
  timeoutMs?: number;
  maxRedirects?: number;
}

export interface FetchTextResult {
  status: number;
  ok: boolean;
  /** Final URL, after any redirects. */
  url: string;
  headers: IncomingHttpHeaders;
  text: string;
}

/** Lowercase header names, as `fetch` would present them. */
function mergeHeaders(
  base: Record<string, string> | undefined,
  extra: Record<string, string>,
): Record<string, string> {
  const merged: Record<string, string> = {};
  for (const [name, value] of Object.entries(base ?? {})) merged[name.toLowerCase()] = value;
  for (const [name, value] of Object.entries(extra)) merged[name.toLowerCase()] = value;
  return merged;
}

function readBody(
  response: import("node:http").IncomingMessage,
  maxBytes: number,
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;
    let settled = false;

    // Destroying the stream on an oversized body also emits `aborted`/`error`;
    // the first reason is the informative one.
    const fail = (error: Error) => {
      if (settled) return;
      settled = true;
      reject(error);
      response.destroy();
    };

    response.on("data", (chunk: Buffer) => {
      total += chunk.byteLength;
      if (total > maxBytes) {
        fail(new Error(`Response body exceeds ${maxBytes} bytes`));
        return;
      }
      chunks.push(chunk);
    });
    response.on("end", () => {
      if (settled) return;
      settled = true;
      resolve(Buffer.concat(chunks));
    });
    response.on("error", (error: Error) => fail(error));
    response.on("aborted", () => fail(new Error("Response was aborted")));
  });
}

/**
 * Send one request, following redirects the way `fetch` would. Only GET and
 * POST are needed here, and a redirect of either becomes a GET when its status
 * says so (303 always, 301/302 for POST), matching `fetch`'s rules.
 */
async function requestText(
  url: URL,
  init: {
    method: string;
    headers: Record<string, string>;
    body?: Buffer;
    maxHeaderSize: number;
    maxBytes: number;
    timeoutMs: number;
    maxRedirects: number;
  },
  redirects = 0,
): Promise<FetchTextResult> {
  const requestFn = url.protocol === "http:" ? httpRequest : httpsRequest;

  const headers = { ...init.headers };
  if (init.body) headers["content-length"] = String(init.body.byteLength);
  else delete headers["content-length"];

  const response = await new Promise<import("node:http").IncomingMessage>((resolve, reject) => {
    const req = requestFn(
      url,
      {
        method: init.method,
        headers,
        maxHeaderSize: init.maxHeaderSize,
      },
      resolve,
    );

    req.on("error", reject);
    req.setTimeout(init.timeoutMs, () => {
      req.destroy(new Error(`Request timed out after ${init.timeoutMs}ms`));
    });

    if (init.body) req.write(init.body);
    req.end();
  });

  const status = response.statusCode ?? 0;
  const location = response.headers.location;

  if (REDIRECT_CODES.has(status) && location && redirects < init.maxRedirects) {
    response.resume();
    const toGet =
      status === 303 ||
      ((status === 301 || status === 302) && !["GET", "HEAD"].includes(init.method));
    const nextHeaders = { ...init.headers };
    if (toGet) {
      delete nextHeaders["content-type"];
      delete nextHeaders["content-length"];
    }

    return requestText(
      new URL(location, url),
      {
        ...init,
        method: toGet ? "GET" : init.method,
        headers: nextHeaders,
        body: toGet ? undefined : init.body,
      },
      redirects + 1,
    );
  }

  const body = await readBody(response, init.maxBytes);

  return {
    status,
    ok: status >= 200 && status < 300,
    url: url.toString(),
    headers: response.headers,
    text: body.toString("utf8"),
  };
}

/**
 * Fetch a document as text with a raised response header limit.
 *
 * `content-encoding` is never requested, so the body arrives uncompressed and
 * needs no decoding — the same as the bare `fetch` calls this replaces.
 */
export function fetchText(
  url: string | URL,
  options: FetchTextOptions = {},
): Promise<FetchTextResult> {
  const body =
    typeof options.body === "string"
      ? Buffer.from(options.body)
      : options.body instanceof Uint8Array
        ? Buffer.from(options.body)
        : undefined;

  const headers = mergeHeaders(options.headers, {});
  if (body && !headers["content-type"]) headers["content-type"] = "text/plain";

  return requestText(new URL(url), {
    method: options.method ?? "GET",
    headers,
    body,
    maxHeaderSize: options.maxHeaderSize ?? DEFAULT_MAX_RESPONSE_HEADERS,
    maxBytes: options.maxBytes ?? DEFAULT_MAX_BYTES,
    timeoutMs: options.timeoutMs ?? DEFAULT_TIMEOUT_MS,
    maxRedirects: options.maxRedirects ?? DEFAULT_MAX_REDIRECTS,
  });
}
