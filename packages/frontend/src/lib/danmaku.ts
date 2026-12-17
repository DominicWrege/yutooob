import type { NormalizedComment } from "@/types";

/**
 * A comment that starts with a timestamp, e.g. `1:23 the chorus`.
 *
 * Only a timestamp at the very start counts: `I like 1:23` is an ordinary
 * comment, while the leading form is the convention timestamped comments use.
 */
export interface TimestampedComment {
  seconds: number;
  text: string;
}

export interface DanmakuComment extends TimestampedComment {
  id: string;
}

const LEADING_TIMESTAMP = /^\s*(?:(\d{1,2}):)?(\d{1,2}):(\d{2})(?!\d)\s+([\s\S]+)$/;

/** Parse a comment whose text starts with a valid timestamp. */
export function parseTimestampedComment(content: string): TimestampedComment | null {
  const match = LEADING_TIMESTAMP.exec(content);
  if (!match) return null;

  const hours = Number(match[1] ?? 0);
  const minutes = Number(match[2]);
  const seconds = Number(match[3]);
  if (minutes > 59 || seconds > 59) return null;

  const text = match[4].replace(/\s+/g, " ").trim();
  if (!text) return null;

  return { seconds: hours * 3600 + minutes * 60 + seconds, text };
}

/** The loaded comments that can be shown as danmaku, in playback order. */
export function extractDanmakuComments(comments: readonly NormalizedComment[]): DanmakuComment[] {
  return comments
    .flatMap((comment) => {
      const parsed = parseTimestampedComment(comment.content);
      return parsed ? [{ id: comment.id, ...parsed }] : [];
    })
    .sort((a, b) => a.seconds - b.seconds);
}
