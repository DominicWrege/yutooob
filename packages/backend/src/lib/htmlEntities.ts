const NAMED_ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: "\u00a0",
  ndash: "\u2013",
  mdash: "\u2014",
  hellip: "\u2026",
  copy: "\u00a9",
  reg: "\u00ae",
  trade: "\u2122",
  middot: "\u00b7",
  bull: "\u2022",
  deg: "\u00b0",
  times: "\u00d7",
  divide: "\u00f7",
};

function fromCodePoint(code: number, fallback: string): string {
  if (!Number.isInteger(code) || code < 0 || code > 0x10ffff) return fallback;
  if (code >= 0xd800 && code <= 0xdfff) return fallback;
  return String.fromCodePoint(code);
}

/**
 * YouTube occasionally returns text with HTML character references rather than
 * the characters themselves (for example Japanese channel names as `&#x30CA;`).
 * Decode the numeric and common named entities we receive, leaving unknown
 * entity-looking text untouched.
 */
export function decodeHtmlEntities(value: string): string {
  return value.replace(
    /&#x([0-9a-f]+);|&#(\d+);|&([a-z][a-z0-9]+);/gi,
    (match, hex: string | undefined, decimal: string | undefined, named: string | undefined) => {
      if (hex) return fromCodePoint(parseInt(hex, 16), match);
      if (decimal) return fromCodePoint(parseInt(decimal, 10), match);
      const replacement = named ? NAMED_ENTITIES[named.toLowerCase()] : undefined;
      return replacement ?? match;
    },
  );
}
