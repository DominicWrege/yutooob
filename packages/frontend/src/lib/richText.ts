/** A run of video text: plain, a bare URL, or a clickable timestamp. */
export type RichTextPart =
  | { kind: "text"; text: string }
  | { kind: "url"; text: string; href: string }
  | { kind: "timestamp"; text: string; seconds: number };

const URL_PATTERN = /(https?:\/\/[^\s<>"']+)/g;
const TIMESTAMP_PATTERN = /(?<![\w:])(?:(\d{1,2}):)?(\d{1,2}):(\d{2})(?!\w)/g;

function parseTimestamps(text: string): RichTextPart[] {
  const parts: RichTextPart[] = [];
  let last = 0;

  for (const match of text.matchAll(TIMESTAMP_PATTERN)) {
    const [token, hourText, minuteText, secondText] = match;
    const minutes = Number(minuteText);
    const seconds = Number(secondText);
    // Clock-looking text such as "1:99" is not a timestamp.
    if (minutes > 59 || seconds > 59) continue;

    const index = match.index ?? 0;
    if (index > last) parts.push({ kind: "text", text: text.slice(last, index) });
    parts.push({
      kind: "timestamp",
      text: token,
      seconds: (Number(hourText) || 0) * 3600 + minutes * 60 + seconds,
    });
    last = index + token.length;
  }

  if (last < text.length) parts.push({ kind: "text", text: text.slice(last) });
  return parts;
}

/**
 * Split plain YouTube text (descriptions and comments) into safe render parts.
 * URLs stay links; standalone m:ss and h:mm:ss tokens become seekable
 * timestamps. Nothing is ever treated as HTML.
 */
export function parseRichText(text: string): RichTextPart[] {
  const parts: RichTextPart[] = [];
  const chunks = text.split(URL_PATTERN);

  for (const [index, chunk] of chunks.entries()) {
    if (!chunk) continue;
    if (index % 2 === 1) {
      parts.push({ kind: "url", text: chunk, href: chunk });
    } else {
      parts.push(...parseTimestamps(chunk));
    }
  }

  return parts;
}
