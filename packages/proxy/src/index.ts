// Node.js port of the Deno proxy from github.com/kira/proxy/deno.ts
// Provides a companion proxy server for those who can't or don't want to use
// the browser extension.

import { createServer } from "node:http";
import { Readable } from "node:stream";
import type { IncomingMessage, ServerResponse } from "node:http";

const PORT = 8080;

const ALLOWED_HEADERS = [
  "Origin",
  "X-Requested-With",
  "Content-Type",
  "Accept",
  "Authorization",
  "x-goog-visitor-id",
  "x-goog-api-key",
  "x-origin",
  "x-youtube-client-version",
  "x-youtube-client-name",
  "x-goog-api-format-version",
  "x-goog-authuser",
  "x-user-agent",
  "Accept-Language",
  "X-Goog-FieldMask",
  "Range",
  "Referer",
  "Cookie",
].join(", ");

function copyHeader(headerName: string, to: Headers, from: Headers) {
  const hdrVal = from.get(headerName);
  if (hdrVal) {
    to.set(headerName, hdrVal);
  }
}

// ---------- Core handler (same logic as deno.ts) ----------

async function handler(request: Request): Promise<Response> {
  const origin = request.headers.get("origin") || "";

  // If options send do CORS preflight
  if (request.method === "OPTIONS") {
    return new Response("", {
      status: 200,
      headers: new Headers({
        "Access-Control-Allow-Origin": origin,
        "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
        "Access-Control-Allow-Headers": ALLOWED_HEADERS,
        "Access-Control-Max-Age": "86400",
        "Access-Control-Allow-Credentials": "true",
      }),
    });
  }

  const url = new URL(request.url, "http://localhost/");
  if (!url.searchParams.has("__host")) {
    return new Response(
      "Request is formatted incorrectly. Please include __host in the query string.",
      { status: 400 },
    );
  }

  // Set the URL host to the __host parameter
  url.host = url.searchParams.get("__host")!;
  url.protocol = "https";
  url.port = "443";
  url.searchParams.delete("__host");

  // Copy headers from the request to the new request
  const request_headers = new Headers(
    JSON.parse(url.searchParams.get("__headers") || "{}"),
  );
  copyHeader("range", request_headers, request.headers);

  if (!request_headers.has("user-agent"))
    copyHeader("user-agent", request_headers, request.headers);

  url.searchParams.delete("__headers");

  if (url.host.includes("youtube")) {
    request_headers.set("origin", "https://www.youtube.com");
    request_headers.set("referer", "https://www.youtube.com/");
  }

  if (request.headers.has("Authorization")) {
    request_headers.set("Authorization", request.headers.get("Authorization")!);
  }

  const fetchRes = await fetch(url, {
    method: request.method,
    headers: request_headers,
    body: request.body || undefined,
    ...(request.body ? { duplex: "half" } : {}),
    credentials: "same-origin",
  } as RequestInit);

  // Construct the return headers
  const headers = new Headers();

  // Copy content headers (skip content-length — fetch() auto-decompresses,
  // so the upstream Content-Length is for the compressed response, not ours).
  copyHeader("content-type", headers, fetchRes.headers);
  copyHeader("content-disposition", headers, fetchRes.headers);
  copyHeader("accept-ranges", headers, fetchRes.headers);
  copyHeader("content-range", headers, fetchRes.headers);

  // Add cors headers
  headers.set("Access-Control-Allow-Origin", origin);
  headers.set("Access-Control-Allow-Headers", ALLOWED_HEADERS);
  headers.set("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  headers.set("Access-Control-Allow-Credentials", "true");

  // Return the proxied response
  return new Response(fetchRes.body, {
    status: fetchRes.status,
    headers,
  });
}

// ---------- Node.js adapter ----------

function incomingToRequest(req: IncomingMessage): Request {
  const url = `http://localhost${req.url || "/"}`;

  // Convert Node headers to Web Headers
  const headers = new Headers();
  for (const [key, value] of Object.entries(req.headers)) {
    if (value !== undefined) {
      if (Array.isArray(value)) {
        for (const v of value) headers.append(key, v);
      } else {
        headers.set(key, value);
      }
    }
  }

  // Stream the incoming body as a Web ReadableStream (if any)
  let body: ReadableStream | undefined;
  if (req.method !== "GET" && req.method !== "HEAD") {
    // Readable.toWeb was added in Node 18
    body = Readable.toWeb(req) as unknown as ReadableStream;
  }

  return new Request(url, {
    method: req.method || "GET",
    headers,
    ...(body ? { body, duplex: "half" } : {}),
  });
}

async function pipeResponse(res: Response, nodeRes: ServerResponse) {
  // Write status and headers
  const status = res.status;
  const headers: Record<string, string> = {};
  res.headers.forEach((value, key) => {
    headers[key] = value;
  });
  nodeRes.writeHead(status, headers);

  // Pipe the Web ReadableStream body to the Node response
  if (res.body) {
    Readable.fromWeb(res.body as any).pipe(nodeRes);
  } else {
    nodeRes.end();
  }
}

const server = createServer(async (req, res) => {
  try {
    const webRequest = incomingToRequest(req);
    const response = await handler(webRequest);
    await pipeResponse(response, res);
  } catch (err) {
    console.error("Proxy error:", err);
    if (!res.headersSent) {
      res.writeHead(500, {
        "Content-Type": "text/plain",
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Headers": ALLOWED_HEADERS,
        "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      });
      res.end("Internal Server Error");
    }
  }
});

server.listen(PORT, () => {
  console.log(`Proxy server running on http://localhost:${PORT}`);
});
