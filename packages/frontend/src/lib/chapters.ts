import { parseTimestampedComment } from "@/lib/danmaku";
import type { NormalizedVideoChapter } from "@/types";

/** A line-local bullet or numbered marker that can precede a timestamp. */
const LIST_MARKER = /^\s*(?:[-*•–—]|\d+[.)])\s*/;

/**
 * Turn a timestamp list in a description or comment into chapters.
 *
 * A list needs at least two lines that start with a timestamp and have a
 * title, e.g. `0:00 Introduction`. Lines that are not part of the list are
 * ignored. Timestamps beyond the known video duration are dropped.
 */
export function chaptersFromText(
  text: string | null | undefined,
  duration: number,
): NormalizedVideoChapter[] {
  if (!text) return [];

  const entries: Array<{ start: number; title: string }> = [];
  for (const rawLine of text.split(/\r?\n/)) {
    const parsed = parseTimestampedComment(rawLine.replace(LIST_MARKER, ""));
    if (!parsed) continue;

    const title = parsed.text.replace(/^[\s\-–—:.]+/, "").trim();
    if (!title) continue;
    entries.push({ start: parsed.seconds, title });
  }

  const total = Number.isFinite(duration) && duration > 0 ? duration : 0;
  const ordered = entries
    .sort((a, b) => a.start - b.start)
    .filter((entry, index, all) => index === 0 || entry.start !== all[index - 1]!.start)
    .filter((entry) => total === 0 || entry.start < total);

  if (ordered.length < 2) return [];

  return ordered.map((entry, index) => ({
    title: entry.title,
    start: entry.start,
    end: index + 1 < ordered.length ? ordered[index + 1]!.start : Math.max(entry.start, total),
    thumbnail: null,
  }));
}

/**
 * Pick the chapters the player should use. A video's native chapters always
 * win; otherwise the description is inspected before the top-sorted comments.
 */
export function resolveVideoChapters({
  native,
  description,
  comments,
  duration,
}: {
  native: NormalizedVideoChapter[];
  description: string | null;
  comments: Array<{ content: string }>;
  duration: number;
}): NormalizedVideoChapter[] {
  if (native.length > 0) return native;

  const descriptionChapters = chaptersFromText(description, duration);
  if (descriptionChapters.length > 0) return descriptionChapters;

  for (const comment of comments) {
    const commentChapters = chaptersFromText(comment.content, duration);
    if (commentChapters.length > 0) return commentChapters;
  }
  return [];
}
