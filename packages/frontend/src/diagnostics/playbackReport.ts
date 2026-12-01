import shaka from "shaka-player/dist/shaka-player.compiled";

import { BUILD_INFO } from "@/buildInfo";

/**
 * The one canonical playback error report.
 *
 * It is built when the player enters a fatal error state and copied verbatim
 * from the watch page's error overlay, so a user can paste one block into a bug
 * report or an AI coding agent and that agent has every piece of context this
 * app has: build, error, tracks, SABR state and the recent event ring.
 *
 * Everything that reaches the report is sanitised: signed googlevideo URLs lose
 * their query, token-ish keys are redacted, stacks and arrays are truncated.
 * This module is pure: `playbackDiagnostics.ts` owns the mutable state.
 */

export const PLAYBACK_REPORT_HEADER = "# yutooob playback report v1";

/** The report keeps the last N events; the diagnostics buffer keeps more. */
export const MAX_REPORT_EVENTS = 20;

const MAX_DATA_ENTRIES = 8;
const MAX_SANITIZE_DEPTH = 4;
const MAX_ARRAY_ITEMS = 8;
const MAX_OBJECT_KEYS = 20;
const MAX_STRING_LENGTH = 400;
const MAX_STACK_LINES = 12;
const MAX_STACK_LINE_LENGTH = 300;
const MAX_BUFFERED_RANGES = 6;
const MAX_DETAIL_LENGTH = 300;

const URL_PATTERN = /\b(?:https?:\/\/|sabr:\/\/)[^\s"'<>\\]+/gi;

/** `token=…`, `sig=…`, `n=…` and friends anywhere in free text. */
const SECRET_ASSIGNMENT_PATTERN =
  /((?:^|[?&;,\s])(?:po_?token|potoken|token|signature|sig|lsig|n|pot|ustreamer[^=\s&]*|authorization|cookie|session|secret|password|api[_-]?key))=[^&\s"']+/gi;

const SENSITIVE_KEY_PATTERN =
  /^(?:authorization|cookie|set-cookie|po_?token|potoken|pot|ustreamer.*|signature|sig|lsig|n|secret|password|session|api[_-]?key|access[_-]?token|id[_-]?token|refresh[_-]?token)$/i;

export type PlaybackEventType =
  | "load"
  | "state"
  | "po-token"
  | "info"
  | "sabr"
  | "manifest"
  | "segment"
  | "backoff"
  | "adaptation"
  | "recoverable"
  | "error";

export interface PlaybackDiagnosticEvent {
  /** Epoch milliseconds. Formatted as UTC time of day in the report. */
  at: number;
  type: PlaybackEventType;
  message: string;
  detail?: unknown;
}

export interface PlaybackFormat {
  itag?: string | number;
  codec?: string;
  mimeType?: string;
  width?: number;
  height?: number;
  frameRate?: number;
  bandwidth?: number;
  channels?: number;
}

export interface PlaybackBufferedRange {
  start: number;
  end: number;
}

export interface PlaybackSabrState {
  streamingUrl: "set" | "missing" | "unknown";
  poToken: "present" | "missing" | "unknown";
  ustreamerConfig: "present" | "missing" | "unknown";
  adapterAttached: boolean;
  /** Segments answered from the adapter's cache instead of the network. */
  cachedSegments?: number;
  /** Extra segments kept from multi-segment responses. */
  storedSegments?: number;
  /** Responses that carried no segment for the request. */
  emptyResponses?: number;
  /** Times the server asked for a backoff before a retry. */
  backoffRetries?: number;
  /** Times a request was rebuilt with a fresh PO token after an attestation ask. */
  attestationRetries?: number;
  /** Times the playback context was reloaded because the server asked for it. */
  playbackReloads?: number;
  /** Bytes currently held in the segment cache. */
  cachedBytes?: number;
}

export interface PlaybackBackoffState {
  attempts: number;
  lastDelayMs?: number;
  lastError?: string;
}

export interface PlaybackSnapshot {
  state: string;
  videoId?: string;
  duration?: number;
  currentTime?: number;
  paused?: boolean;
  readyState?: number;
  networkState?: number;
  buffered?: PlaybackBufferedRange[];
  video?: PlaybackFormat;
  audio?: PlaybackFormat;
  variantCount?: number;
  bandwidthEstimate?: number;
  sabr?: PlaybackSabrState;
  backoff?: PlaybackBackoffState;
}

export interface PlaybackErrorInfo {
  name?: string;
  severity?: number;
  severityName?: string;
  category?: number;
  categoryName?: string;
  code?: number;
  codeName?: string;
  message: string;
  stack?: string;
  data?: unknown[];
  /** Where the app caught it: `player.error`, `streaming.failureCallback`, … */
  source?: string;
}

export interface PlaybackReportEvent {
  at: string;
  type: string;
  message: string;
  detail?: unknown;
}

export interface PlaybackReport {
  header: string;
  generatedAt: string;
  build: { commit: string; version: string; mode: string };
  page: { path: string; videoId: string | null };
  env: { userAgent: string; language: string; viewport: string; shaka: string };
  error: PlaybackErrorInfo;
  playback: PlaybackSnapshot;
  events: PlaybackReportEvent[];
}

export interface PlaybackReportInput {
  error: PlaybackErrorInfo;
  snapshot: PlaybackSnapshot;
  events: PlaybackDiagnosticEvent[];
}

function truncate(value: string, max: number): string {
  if (value.length <= max) return value;
  return `${value.slice(0, max)}…[+${value.length - max} chars]`;
}

/**
 * Keep the origin and path of a URL, drop the query and fragment. Signed
 * googlevideo URLs carry their signature in the query, and the proxy's
 * `__host` parameter is the only query value worth keeping.
 */
export function redactUrl(value: string): string {
  const trimmed = value.trim();
  if (trimmed.startsWith("sabr://")) return trimmed;

  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const url = new URL(trimmed);
      const upstreamHost = url.searchParams.get("__host");
      const suffix = upstreamHost ? `?__host=${upstreamHost}` : "";
      return `${url.origin}${url.pathname}${suffix}`;
    } catch {
      return truncate(trimmed.split("?")[0], MAX_STRING_LENGTH);
    }
  }

  if (trimmed.startsWith("/")) {
    const [path, query = ""] = trimmed.split("?");
    const upstreamHost = new URLSearchParams(query).get("__host");
    return upstreamHost ? `${path}?__host=${upstreamHost}` : path;
  }

  if (/^(?:data|blob):/i.test(trimmed)) {
    return `[${trimmed.slice(0, trimmed.indexOf(":")).toLowerCase()} URI]`;
  }

  return truncate(trimmed, MAX_STRING_LENGTH);
}

/** Strip signed URL queries and token assignments from arbitrary text. */
export function redactText(value: string): string {
  const withoutUrls = value.replace(URL_PATTERN, (match) => redactUrl(match));
  const withoutSecrets = withoutUrls.replace(SECRET_ASSIGNMENT_PATTERN, "$1=[redacted]");
  return truncate(withoutSecrets, MAX_STRING_LENGTH);
}

function redactStack(stack: string | undefined): string | undefined {
  if (!stack) return undefined;
  const lines = stack
    .split("\n")
    .slice(0, MAX_STACK_LINES)
    .map((line) => truncate(redactText(line), MAX_STACK_LINE_LENGTH));
  return lines.join("\n");
}

function safeJson(value: unknown): string {
  try {
    return String(JSON.stringify(value));
  } catch {
    return String(value);
  }
}

function sanitizeHeaders(headers: Headers): unknown {
  const output: Record<string, unknown> = {};
  let count = 0;
  headers.forEach((value, key) => {
    if (count++ >= MAX_OBJECT_KEYS) return;
    output[key] = SENSITIVE_KEY_PATTERN.test(key) ? "[redacted]" : truncate(redactText(value), 200);
  });
  return output;
}

/**
 * Convert anything that can appear inside `shaka.util.Error#data` into bounded,
 * JSON-safe, redacted data. Never returns the original object graph.
 */
export function sanitizeValue(value: unknown, depth = 0): unknown {
  if (value === null) return null;
  if (value === undefined) return "undefined";

  const type = typeof value;
  if (type === "string") return redactText(value as string);
  if (type === "number" || type === "boolean") return value;
  if (type === "bigint" || type === "symbol") return String(value);
  if (type === "function") return "[function]";

  if (depth >= MAX_SANITIZE_DEPTH) return "[max depth]";

  if (value instanceof Error) {
    return {
      name: value.name,
      message: redactText(value.message ?? ""),
      stack: redactStack(value.stack),
    };
  }

  if (typeof ArrayBuffer !== "undefined" && value instanceof ArrayBuffer) {
    return `[ArrayBuffer ${value.byteLength} bytes]`;
  }
  if (ArrayBuffer.isView(value)) {
    return `[${value.constructor?.name ?? "TypedArray"} ${value.byteLength} bytes]`;
  }
  if (typeof Headers !== "undefined" && value instanceof Headers) {
    return sanitizeHeaders(value);
  }
  if (Array.isArray(value)) {
    return value.slice(0, MAX_ARRAY_ITEMS).map((item) => sanitizeValue(item, depth + 1));
  }
  if (typeof Map !== "undefined" && value instanceof Map) {
    return `[Map ${value.size} entries]`;
  }
  if (typeof Set !== "undefined" && value instanceof Set) {
    return `[Set ${value.size} entries]`;
  }

  if (type === "object") {
    const output: Record<string, unknown> = {};
    let count = 0;
    for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
      if (count++ >= MAX_OBJECT_KEYS) {
        output["…"] = "[truncated]";
        break;
      }
      output[key] = SENSITIVE_KEY_PATTERN.test(key) ? "[redacted]" : sanitizeValue(item, depth + 1);
    }
    return output;
  }

  return redactText(String(value));
}

interface ShakaErrorLike {
  severity: number;
  category: number;
  code: number;
  message?: string;
  stack?: string;
  data?: unknown[];
}

export function isShakaErrorLike(error: unknown): error is ShakaErrorLike {
  if (!error || typeof error !== "object") return false;
  const candidate = error as Record<string, unknown>;
  return (
    typeof candidate.severity === "number" &&
    typeof candidate.category === "number" &&
    typeof candidate.code === "number"
  );
}

type NumericEnum = Record<string, unknown>;

function reverseEnum(
  enumObject: NumericEnum | undefined,
  value: number | undefined,
): string | undefined {
  if (!enumObject || value === undefined) return undefined;
  for (const [name, enumValue] of Object.entries(enumObject)) {
    if (enumValue === value) return name;
  }
  return undefined;
}

const ErrorEnums = shaka.util.Error as unknown as {
  Severity?: NumericEnum;
  Category?: NumericEnum;
  Code?: NumericEnum;
};

/** Turn whatever the player threw into the report's error section. */
export function describePlaybackError(error: unknown, source?: string): PlaybackErrorInfo {
  if (isShakaErrorLike(error)) {
    const data = Array.isArray(error.data)
      ? error.data.slice(0, MAX_DATA_ENTRIES).map((entry) => sanitizeValue(entry))
      : error.data === undefined
        ? undefined
        : [sanitizeValue(error.data)];

    return {
      name: "shaka.util.Error",
      severity: error.severity,
      severityName: reverseEnum(ErrorEnums.Severity, error.severity),
      category: error.category,
      categoryName: reverseEnum(ErrorEnums.Category, error.category),
      code: error.code,
      codeName: reverseEnum(ErrorEnums.Code, error.code),
      message: redactText(error.message ?? ""),
      stack: redactStack(error.stack),
      data,
      source,
    };
  }

  if (error instanceof Error) {
    return {
      name: error.name || "Error",
      message: redactText(error.message ?? ""),
      stack: redactStack(error.stack),
      source,
    };
  }

  if (typeof error === "string") {
    return { name: "string", message: redactText(error), source };
  }

  if (error && typeof error === "object") {
    return {
      name: "object",
      message: truncate(redactText(safeJson(sanitizeValue(error))), MAX_STRING_LENGTH),
      data: [sanitizeValue(error)],
      source,
    };
  }

  return { name: typeof error, message: redactText(String(error)), source };
}

export function shakaVersion(): string {
  try {
    return typeof shaka.Player.version === "string" ? shaka.Player.version : "unknown";
  } catch {
    return "unknown";
  }
}

function sanitizeFormat(format: PlaybackFormat): PlaybackFormat {
  return {
    itag: typeof format.itag === "string" ? redactText(format.itag) : format.itag,
    codec: format.codec === undefined ? undefined : redactText(format.codec),
    mimeType: format.mimeType === undefined ? undefined : redactText(format.mimeType),
    width: format.width,
    height: format.height,
    frameRate: format.frameRate,
    bandwidth: format.bandwidth,
    channels: format.channels,
  };
}

function sanitizeSnapshot(snapshot: PlaybackSnapshot): PlaybackSnapshot {
  return {
    ...snapshot,
    videoId: snapshot.videoId === undefined ? undefined : redactText(snapshot.videoId),
    buffered: snapshot.buffered?.slice(0, MAX_BUFFERED_RANGES),
    video: snapshot.video ? sanitizeFormat(snapshot.video) : undefined,
    audio: snapshot.audio ? sanitizeFormat(snapshot.audio) : undefined,
    backoff: snapshot.backoff
      ? {
          attempts: snapshot.backoff.attempts,
          lastDelayMs: snapshot.backoff.lastDelayMs,
          lastError:
            snapshot.backoff.lastError === undefined
              ? undefined
              : redactText(snapshot.backoff.lastError),
        }
      : undefined,
  };
}

export function createPlaybackReport(input: PlaybackReportInput): PlaybackReport {
  const snapshot = sanitizeSnapshot(input.snapshot);
  const events = input.events.slice(-MAX_REPORT_EVENTS).map<PlaybackReportEvent>((event) => ({
    at: new Date(event.at).toISOString(),
    type: event.type,
    message: redactText(event.message),
    detail: event.detail === undefined ? undefined : sanitizeValue(event.detail),
  }));

  const path = typeof location !== "undefined" ? location.pathname : "unknown";

  return {
    header: PLAYBACK_REPORT_HEADER,
    generatedAt: new Date().toISOString(),
    build: { ...BUILD_INFO },
    page: { path, videoId: snapshot.videoId ?? null },
    env: {
      userAgent: typeof navigator !== "undefined" ? redactText(navigator.userAgent) : "unknown",
      language: typeof navigator !== "undefined" ? navigator.language : "unknown",
      viewport:
        typeof window !== "undefined" ? `${window.innerWidth}x${window.innerHeight}` : "unknown",
      shaka: shakaVersion(),
    },
    error: input.error,
    playback: snapshot,
    events,
  };
}

function formatNumber(value: number | undefined): string {
  return typeof value === "number" && Number.isFinite(value) ? String(value) : "unknown";
}

function formatSeconds(value: number | undefined): string {
  return typeof value === "number" && Number.isFinite(value) ? `${value.toFixed(3)}s` : "unknown";
}

function formatBool(value: boolean | undefined): string {
  return typeof value === "boolean" ? String(value) : "unknown";
}

function formatTrack(format: PlaybackFormat | undefined): string {
  if (!format) return "unknown";
  const parts: string[] = [];
  if (format.itag !== undefined) parts.push(`itag=${format.itag}`);
  if (format.codec) parts.push(`codec=${format.codec}`);
  if (format.width !== undefined && format.height !== undefined) {
    parts.push(`${format.width}x${format.height}`);
  }
  if (format.frameRate !== undefined) parts.push(`${format.frameRate}fps`);
  if (format.bandwidth !== undefined) parts.push(`${format.bandwidth}bps`);
  if (format.channels !== undefined) parts.push(`channels=${format.channels}`);
  return parts.length > 0 ? parts.join(" ") : "unknown";
}

function formatBuffered(ranges: PlaybackBufferedRange[] | undefined): string {
  if (!ranges || ranges.length === 0) return "none";
  return ranges.map((range) => `${range.start.toFixed(3)}-${range.end.toFixed(3)}s`).join(", ");
}

function formatDetail(detail: unknown): string {
  if (typeof detail === "string") return truncate(detail, MAX_DETAIL_LENGTH);
  return truncate(safeJson(detail), MAX_DETAIL_LENGTH);
}

function formatSeverity(error: PlaybackErrorInfo): string {
  if (error.severity === undefined) return "unknown";
  return `${error.severity}${error.severityName ? ` (${error.severityName})` : ""}`;
}

function formatCategory(error: PlaybackErrorInfo): string {
  if (error.category === undefined) return "unknown";
  return `${error.category}${error.categoryName ? ` (${error.categoryName})` : ""}`;
}

function formatCode(error: PlaybackErrorInfo): string {
  if (error.code === undefined) return "unknown";
  return `${error.code}${error.codeName ? ` (${error.codeName})` : ""}`;
}

/** Render the report as the single text block the user copies. */
export function formatPlaybackReport(report: PlaybackReport): string {
  const lines: string[] = [
    report.header,
    "# Paste this whole block into a bug report or an AI coding agent.",
    "# Secrets, cookies and signed URL query parameters are redacted.",
    "",
    `generated: ${report.generatedAt}`,
    "",
    "## build",
    `commit: ${report.build.commit}`,
    `version: ${report.build.version}`,
    `mode: ${report.build.mode}`,
    "",
    "## page",
    `path: ${report.page.path}`,
    `videoId: ${report.page.videoId ?? "unknown"}`,
    `url: ${report.page.path}${report.page.videoId ? `?v=${report.page.videoId}` : ""}`,
    `userAgent: ${report.env.userAgent}`,
    `language: ${report.env.language}`,
    `viewport: ${report.env.viewport}`,
    `shaka: ${report.env.shaka}`,
    "",
    "## error",
    `name: ${report.error.name ?? "unknown"}`,
    `severity: ${formatSeverity(report.error)}`,
    `category: ${formatCategory(report.error)}`,
    `code: ${formatCode(report.error)}`,
    `source: ${report.error.source ?? "unknown"}`,
    `message: ${report.error.message || "unknown"}`,
  ];

  if (report.error.stack) {
    lines.push("stack:", ...report.error.stack.split("\n").map((line) => `  ${line}`));
  }
  if (report.error.data && report.error.data.length > 0) {
    lines.push("data:");
    report.error.data.forEach((entry, index) => {
      lines.push(`  [${index}] ${formatDetail(entry)}`);
    });
  }

  const playback = report.playback;
  lines.push(
    "",
    "## playback",
    `state: ${playback.state}`,
    `duration: ${formatSeconds(playback.duration)}`,
    `currentTime: ${formatSeconds(playback.currentTime)}`,
    `paused: ${formatBool(playback.paused)}`,
    `readyState: ${formatNumber(playback.readyState)}`,
    `networkState: ${formatNumber(playback.networkState)}`,
    `buffered: ${formatBuffered(playback.buffered)}`,
    `video: ${formatTrack(playback.video)}`,
    `audio: ${formatTrack(playback.audio)}`,
    `variants: ${formatNumber(playback.variantCount)}`,
    `bandwidthEstimate: ${formatNumber(playback.bandwidthEstimate)}`,
    `sabr.streamingUrl: ${playback.sabr?.streamingUrl ?? "unknown"}`,
    `sabr.poToken: ${playback.sabr?.poToken ?? "unknown"}`,
    `sabr.ustreamerConfig: ${playback.sabr?.ustreamerConfig ?? "unknown"}`,
    `sabr.adapterAttached: ${formatBool(playback.sabr?.adapterAttached)}`,
    `sabr.cachedSegments: ${playback.sabr?.cachedSegments ?? "unknown"}`,
    `sabr.storedSegments: ${playback.sabr?.storedSegments ?? "unknown"}`,
    `sabr.emptyResponses: ${playback.sabr?.emptyResponses ?? "unknown"}`,
    `sabr.backoffRetries: ${playback.sabr?.backoffRetries ?? "unknown"}`,
    `sabr.attestationRetries: ${playback.sabr?.attestationRetries ?? "unknown"}`,
    `sabr.playbackReloads: ${playback.sabr?.playbackReloads ?? "unknown"}`,
    `sabr.cachedBytes: ${playback.sabr?.cachedBytes ?? "unknown"}`,
    `backoff.attempts: ${formatNumber(playback.backoff?.attempts ?? 0)}`,
    `backoff.lastDelayMs: ${formatNumber(playback.backoff?.lastDelayMs)}`,
    `backoff.lastError: ${playback.backoff?.lastError ?? "none"}`,
  );

  lines.push("", `## recent events (last ${report.events.length}, oldest first)`);
  if (report.events.length === 0) {
    lines.push("none");
  }
  for (const event of report.events) {
    const detail = event.detail === undefined ? "" : ` ${formatDetail(event.detail)}`;
    lines.push(`${event.at.slice(11, 23)} ${event.type} ${event.message}${detail}`);
  }

  return `${lines.join("\n")}\n`;
}
