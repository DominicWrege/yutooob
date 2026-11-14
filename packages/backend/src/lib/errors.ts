import type { ContentfulStatusCode } from "hono/utils/http-status";

/**
 * Error carrying an HTTP status and a machine-readable code. Routes may throw
 * these freely; the auth router's `onError` maps them to the OpenAPI `Error`
 * shape (`{ error, message }`).
 */
export class HttpError extends Error {
  constructor(
    readonly status: ContentfulStatusCode,
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "HttpError";
  }
}
