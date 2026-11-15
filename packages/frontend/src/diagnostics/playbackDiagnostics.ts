import {
  createPlaybackReport,
  describePlaybackError,
  formatPlaybackReport,
  redactText,
  redactUrl,
  type PlaybackBackoffState,
  type PlaybackDiagnosticEvent,
  type PlaybackErrorInfo,
  type PlaybackEventType,
  type PlaybackReport,
  type PlaybackSnapshot,
} from "@/diagnostics/playbackReport";

/**
 * Mutable, app-wide playback diagnostics.
 *
 * The watch page feeds it a small ring of player/streaming events, the SABR
 * adapter records segment requests and backoff retries, and when the player
 * dies the composable asks for one report. The report is published to
 * `window.__yutooobPlaybackError` (the copy-paste text),
 * `window.__yutooobPlaybackReport` (the same content as an object) and
 * `console.error`, so it survives in devtools after the overlay is dismissed.
 *
 * Module scope is deliberate: both the composable and the SABR adapter write to
 * it, and there is exactly one player on the page.
 */

/** Collected events; the report itself keeps the last 20. */
const MAX_EVENTS = 40;

/** Two error surfaces report the same fatal error; only log the first. */
const DUPLICATE_WINDOW_MS = 2_000;

export interface PlaybackErrorCapture {
  report: PlaybackReport;
  text: string;
  /** The same error was already reported microseconds ago; nothing was logged. */
  duplicate: boolean;
}

export class PlaybackDiagnostics {
  private eventBuffer: PlaybackDiagnosticEvent[] = [];
  private backoffState: PlaybackBackoffState = { attempts: 0 };
  private storedReport: PlaybackReport | null = null;
  private storedReportText: string | null = null;
  private lastErrorSignature = "";
  private lastErrorAt = 0;

  /** Start a new playback session: forget the previous video's events. */
  startVideo(videoId: string): void {
    this.eventBuffer = [];
    this.backoffState = { attempts: 0 };
    this.lastErrorSignature = "";
    this.lastErrorAt = 0;
    this.pushEvent("load", `videoId=${videoId}`);
  }

  pushEvent(type: PlaybackEventType, message: string, detail?: unknown): void {
    this.eventBuffer.push({
      at: Date.now(),
      type,
      message,
      detail: detail === undefined ? undefined : sanitizeDetail(detail),
    });
    if (this.eventBuffer.length > MAX_EVENTS) {
      this.eventBuffer.splice(0, this.eventBuffer.length - MAX_EVENTS);
    }
  }

  noteSegmentRequest(uri: string, requestType: string, attempt: number): void {
    this.pushEvent("segment", `request ${requestType} ${redactUrl(uri)}`, { attempt });
  }

  noteSegmentResponse(uri: string, status: number): void {
    this.pushEvent("segment", `response ${status} ${redactUrl(uri)}`);
  }

  noteSabrStatus(outcome: string, detail?: Record<string, unknown>): void {
    this.pushEvent("sabr", outcome, detail);
  }

  noteBackoff(delayMs: number, attempt: number): void {
    this.backoffState.attempts = Math.max(this.backoffState.attempts, attempt);
    this.backoffState.lastDelayMs = delayMs;
    this.pushEvent("backoff", `server asked for ${delayMs}ms`, { attempt });
  }

  noteBackoffFailure(message: string, attempts: number): void {
    this.backoffState.attempts = Math.max(this.backoffState.attempts, attempts);
    this.backoffState.lastError = redactText(message);
    this.pushEvent("backoff", "retries exhausted", { error: this.backoffState.lastError });
  }

  noteRecoverable(error: unknown): void {
    const info = describePlaybackError(error);
    this.pushEvent("recoverable", info.message, { code: info.code, category: info.categoryName });
  }

  noteAdaptation(detail: Record<string, unknown>): void {
    this.pushEvent("adaptation", "format switch", detail);
  }

  /**
   * Build, log and expose the report for one error. `source` names the surface
   * that caught it (`player.error`, `streaming.failureCallback`, …).
   */
  capture(error: unknown, snapshot: PlaybackSnapshot, source: string): PlaybackErrorCapture {
    const info: PlaybackErrorInfo = describePlaybackError(error, source);
    const signature = [
      info.severity ?? "",
      info.category ?? "",
      info.code ?? "",
      info.message,
    ].join(":");
    const now = Date.now();

    if (
      this.storedReport &&
      this.storedReportText &&
      signature === this.lastErrorSignature &&
      now - this.lastErrorAt < DUPLICATE_WINDOW_MS
    ) {
      return { report: this.storedReport, text: this.storedReportText, duplicate: true };
    }

    const report = createPlaybackReport({ error: info, snapshot, events: this.eventBuffer });
    const text = formatPlaybackReport(report);

    this.storedReport = report;
    this.storedReportText = text;
    this.lastErrorSignature = signature;
    this.lastErrorAt = now;

    // Keep the same block available after the overlay is gone, and in devtools
    // after a reload of the page state. `copy(window.__yutooobPlaybackError)`
    // is the documented escape hatch.
    if (typeof window !== "undefined") {
      window.__yutooobPlaybackError = text;
      window.__yutooobPlaybackReport = report;
    }
    console.error(text);

    return { report, text, duplicate: false };
  }

  get lastReport(): PlaybackReport | null {
    return this.storedReport;
  }

  get lastReportText(): string | null {
    return this.storedReportText;
  }

  get events(): PlaybackDiagnosticEvent[] {
    return [...this.eventBuffer];
  }

  get backoff(): PlaybackBackoffState {
    return { ...this.backoffState };
  }
}

/** Bound every detail value now so the ring cannot grow a large object graph. */
function sanitizeDetail(detail: unknown): unknown {
  if (detail === null || typeof detail !== "object") {
    return typeof detail === "string" ? redactText(detail) : detail;
  }
  if (Array.isArray(detail)) {
    return detail.slice(0, 8).map((item) => sanitizeDetail(item));
  }
  const output: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(detail as Record<string, unknown>)) {
    if (
      /^(?:po_?token|potoken|token|signature|sig|lsig|n|pot|ustreamer.*|authorization|cookie|secret|password)$/i.test(
        key,
      )
    ) {
      output[key] = "[redacted]";
    } else {
      output[key] = sanitizeDetail(value);
    }
  }
  return output;
}

export const playbackDiagnostics = new PlaybackDiagnostics();
