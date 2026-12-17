import type { SponsorBlockResponse } from "@/types";
import { apiBase } from "@/lib/basePath";

const BASE_URL = apiBase;

/** An HTTP failure that keeps the status, so callers can react to 410/400. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

/** True when a pagination cursor went stale (or was rejected). */
export function isExpiredCursor(error: unknown): boolean {
  return error instanceof ApiError && (error.status === 410 || error.status === 400);
}

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const res = await fetch(`${BASE_URL}${path}`, {
    headers: {
      "Content-Type": "application/json",
      ...options?.headers,
    },
    ...options,
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new ApiError(res.status, body.message || body.error || `HTTP ${res.status}`);
  }
  if (res.status === 204) return undefined as T;
  return res.json();
}

async function requestBlob(path: string): Promise<Blob> {
  const res = await fetch(`${BASE_URL}${path}`);
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new ApiError(res.status, body.message || body.error || `HTTP ${res.status}`);
  }
  return res.blob();
}

/** POST a raw body (OPML, …) rather than JSON. */
async function postText<T>(path: string, body: string, contentType: string): Promise<T> {
  const res = await fetch(`${BASE_URL}${path}`, {
    method: "POST",
    headers: { "Content-Type": contentType },
    body,
  });
  if (!res.ok) {
    const parsed = await res.json().catch(() => ({}));
    throw new ApiError(res.status, parsed.message || parsed.error || `HTTP ${res.status}`);
  }
  return res.json();
}

export const api = {
  get: <T>(path: string) => request<T>(path),
  /**
   * SponsorBlock segments for one video. The backend caches the upstream fetch,
   * so calling this per watch is cheap; the browser never asks SponsorBlock.
   */
  getSponsorSegments: (videoId: string) =>
    request<SponsorBlockResponse>(`/sponsorblock/${encodeURIComponent(videoId)}`),
  post: <T>(path: string, body?: unknown) =>
    request<T>(path, { method: "POST", body: body ? JSON.stringify(body) : undefined }),
  put: <T>(path: string, body?: unknown) =>
    request<T>(path, { method: "PUT", body: body ? JSON.stringify(body) : undefined }),
  delete: <T>(path: string) => request<T>(path, { method: "DELETE" }),
  getBlob: (path: string) => requestBlob(path),
  postText: <T>(path: string, body: string, contentType: string) =>
    postText<T>(path, body, contentType),
};
