import { XMLParser, XMLValidator } from "fast-xml-parser";

import type { SubscriptionView } from "./subscriptions.js";

/**
 * OPML is the interchange format every podcast/RSS reader and YouTube's own
 * takeout use for subscription lists. YouTube exports one outline per channel
 * with an `xmlUrl` pointing at `https://www.youtube.com/feeds/videos.xml?channel_id=UC…`;
 * other tools nest them under category folders and sometimes only carry an
 * `htmlUrl`. Import accepts any of those shapes.
 */

/** Reject documents above this size before parsing them. */
export const OPML_MAX_BYTES = 1024 * 1024;

/** A single import cannot be larger than this many channels. */
export const OPML_MAX_ENTRIES = 2000;

const CHANNEL_ID = /^UC[\w-]{22}$/;

/** A YouTube channel id embedded in a URL or a title. */
const CHANNEL_ID_ANYWHERE = /\bUC[\w-]{22}\b/;

export interface OpmlEntry {
  channelId: string;
  name: string;
}

export interface ParsedOpml {
  entries: OpmlEntry[];
  /** Feed-like outlines that did not name a YouTube channel. */
  invalid: number;
}

/** Thrown for documents that are not OPML at all. */
export class OpmlParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "OpmlParseError";
  }
}

function escapeXml(value: string): string {
  return value.replace(
    /[&<>"']/g,
    (character) =>
      ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&apos;",
      })[character]!,
  );
}

/**
 * Export as the flat OPML 2.0 document YouTube itself imports: one outline per
 * channel with both the RSS feed and the channel page, so other readers can
 * follow the same list.
 */
export function buildSubscriptionsOpml(channels: SubscriptionView[]): string {
  const lines = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<opml version="2.0">',
    "  <head>",
    "    <title>Yutooob subscriptions</title>",
    `    <dateCreated>${new Date().toUTCString()}</dateCreated>`,
    "  </head>",
    "  <body>",
  ];

  for (const channel of channels) {
    const name = escapeXml(channel.channelName);
    const feedUrl = `https://www.youtube.com/feeds/videos.xml?channel_id=${channel.channelId}`;
    const channelUrl = `https://www.youtube.com/channel/${channel.channelId}`;
    lines.push(
      `    <outline text="${name}" title="${name}" type="rss" xmlUrl="${feedUrl}" htmlUrl="${channelUrl}"/>`,
    );
  }

  lines.push("  </body>", "</opml>", "");
  return lines.join("\n");
}

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: "",
  parseAttributeValue: false,
  parseTagValue: false,
  trimValues: true,
});

type Attributes = Record<string, string>;

/** Collect `outline` attribute maps from anywhere in the document, in order. */
function collectOutlines(node: unknown, outlines: Attributes[]): void {
  if (!node || typeof node !== "object") return;

  if (Array.isArray(node)) {
    for (const item of node) collectOutlines(item, outlines);
    return;
  }

  for (const [key, value] of Object.entries(node as Record<string, unknown>)) {
    if (key.toLowerCase() === "outline") {
      for (const item of Array.isArray(value) ? value : [value]) {
        if (!item || typeof item !== "object") continue;
        const attributes: Attributes = {};
        for (const [name, attribute] of Object.entries(item as Record<string, unknown>)) {
          if (typeof attribute === "string") attributes[name.toLowerCase()] = attribute;
        }
        outlines.push(attributes);
      }
    }

    collectOutlines(value, outlines);
  }
}

/** Find a channel id in any of a set of URLs (or titles). */
function extractChannelId(attributes: Attributes): string | null {
  const candidates = [
    attributes.xmlurl,
    attributes.url,
    attributes.htmlurl,
    attributes.link,
    attributes.text,
    attributes.title,
  ].filter((value): value is string => Boolean(value));

  for (const value of candidates) {
    const fromQuery = /[?&]channel_id=(UC[\w-]{22})/.exec(value);
    if (fromQuery) return fromQuery[1];

    const fromPath = /\/channel\/(UC[\w-]{22})/.exec(value);
    if (fromPath) return fromPath[1];

    const anywhere = CHANNEL_ID_ANYWHERE.exec(value);
    if (anywhere) return anywhere[0];
  }

  return null;
}

/**
 * Parse an OPML document into channel entries. Duplicate channels collapse to
 * the first outline that names them, and non-YouTube feeds are counted but not
 * imported.
 */
export function parseSubscriptionsOpml(xml: string): ParsedOpml {
  const validation = XMLValidator.validate(xml);
  if (validation !== true) {
    throw new OpmlParseError(`Invalid XML: ${validation.err.msg}`);
  }

  const document = parser.parse(xml) as unknown;
  const root =
    document && typeof document === "object" ? (document as Record<string, unknown>) : {};
  const isOpml = Object.keys(root).some((key) => key.toLowerCase() === "opml");
  if (!isOpml) throw new OpmlParseError("Document is not OPML");

  const outlines: Attributes[] = [];
  collectOutlines(root, outlines);

  const entries: OpmlEntry[] = [];
  const seen = new Set<string>();
  let invalid = 0;

  for (const attributes of outlines) {
    const isFeed =
      attributes.xmlurl || attributes.url || attributes.htmlurl || attributes.type === "rss";
    if (!isFeed) continue; // A folder outline (`Subscriptions`, `News`, …).

    const channelId = extractChannelId(attributes);
    if (!channelId || !CHANNEL_ID.test(channelId)) {
      invalid += 1;
      continue;
    }

    if (seen.has(channelId)) continue;
    seen.add(channelId);

    const name = attributes.title?.trim() || attributes.text?.trim() || channelId;
    entries.push({ channelId, name });
  }

  return { entries, invalid };
}
