import type { MiddlewareHandler } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import { HttpError } from "../lib/errors.js";

interface Bucket {
  count: number;
  resetAt: number;
}

export interface RateLimitOptions {
  /** Window length in milliseconds. */
  windowMs: number;
  /** Requests allowed per window, per client. */
  max: number;
  /** Read X-Forwarded-For instead of the socket address. */
  trustProxy?: boolean;
}

/**
 * Requests seen since the last sweep, after which expired buckets are dropped
 * so the map cannot grow without bound.
 */
const SWEEP_EVERY = 1_000;

function clientKey(c: any, trustProxy: boolean): string {
  if (trustProxy) {
    const forwarded = c.req.header("x-forwarded-for");
    const first = forwarded?.split(",")[0]?.trim();
    if (first) return first;
  }

  const address = c.env?.incoming?.socket?.remoteAddress;
  return typeof address === "string" && address.length > 0 ? address : "unknown";
}

/**
 * Fixed-window, in-memory rate limiter. It is per process, so several backend
 * replicas each allow their own budget; that is enough for a single-server
 * deployment and keeps the dependency list small.
 */
export function rateLimit({
  windowMs,
  max,
  trustProxy = false,
}: RateLimitOptions): MiddlewareHandler {
  const buckets = new Map<string, Bucket>();
  let seen = 0;

  return async (c, next) => {
    const now = Date.now();

    if (++seen >= SWEEP_EVERY) {
      seen = 0;
      for (const [key, bucket] of buckets) {
        if (bucket.resetAt <= now) buckets.delete(key);
      }
    }

    const key = clientKey(c, trustProxy);
    const bucket = buckets.get(key);

    if (!bucket || bucket.resetAt <= now) {
      buckets.set(key, { count: 1, resetAt: now + windowMs });
      await next();
      return;
    }

    bucket.count += 1;
    if (bucket.count > max) {
      const retryAfter = Math.max(1, Math.ceil((bucket.resetAt - now) / 1000));
      c.header("Retry-After", String(retryAfter));
      throw new HttpError(
        429 as ContentfulStatusCode,
        "TooManyRequests",
        "Too many requests, slow down",
      );
    }

    await next();
  };
}
