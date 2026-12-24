import { Parser } from "htmlparser2";
import { readBoundedHtmlText, readHtmlExcerpt } from "../read-document/extractors/html-plain-text.js";

// A parser stack is cheap at ordinary depths. Scoring a deep subtree
// repeatedly walks the same ancestors and their text. Charge the excess
// over 16 levels quadratically, counting 128 text characters as one node.
const MAX_DEPTH = 96;
const MAX_ELEMENTS = 60_000;
const MAX_DEEP_WORK = 1_200_000;
const MAX_MARKERS = 16_000;
const MAX_READER_PAIRS = 12_000_000;
const MAX_DEFUDDLE_PAIRS = 2_400_000;
const MAX_TURNDOWN_PAIRS = 8_000_000;
const MAX_PLAIN = 500_000;
const HIDDEN = new Set(["script", "style", "noscript", "head", "nav", "footer"]);

export const REDUCED = "Formatting reduced to plain text because the page exceeded extraction limits.";

// Sent before any parser or regular expression that might exceed the deadline.
export function pageExcerpt(source: string): string {
  return readHtmlExcerpt(source.slice(0, 1_000_000), HIDDEN, 16_384);
}

export function plainPage(source: string): string {
  // The document reader accepts XML self-closing tags. HTML raw-text
  // elements stay hidden until their end tag, even on the deep fallback.
  const html = source.replace(/<(script|style)(?=[\s/])[^<>]*\/\s*>/gi, "<$1>");
  const { text, cut } = readBoundedHtmlText(html, HIDDEN, MAX_PLAIN);
  return (text || "[No visible text in the bounded page excerpt.]") + (cut ? "\n[truncated]" : "");
}

// Sum k*(k-1)/2 per parent, incrementally. A thousand rows with a
// handful of cells each cost much less than one long run of siblings.
// Stop before htmlparser2's own stack operations can become expensive.
export function inspectHtml(source: string) {
  const siblings = [0];
  let depth = 0;
  let elements = 0;
  let pairs = 0;
  let deepWork = 0;
  let tooDeep = false;
  let rawStart = -1;
  let end = source.length;
  const titleParts: string[] = [];
  let inTitle = false;
  let haveTitle = false;
  const parser: Parser = new Parser({
    onopentagname(name) {
      if (name === "script" || name === "style") rawStart = parser.startIndex;
    },
    onopentag(name) {
      pairs += siblings[depth]!;
      siblings[depth]!++;
      siblings[++depth] = 0;
      elements++;
      deepWork += Math.max(0, depth - 16) ** 2;
      if (depth > MAX_DEPTH) {
        tooDeep = true;
        parser.pause();
      }
      if (name === "title" && !haveTitle) inTitle = true;
    },
    ontext(text) {
      if (inTitle) titleParts.push(text);
      if (rawStart < 0) deepWork += Math.max(0, depth - 16) ** 2 * text.length / 128;
    },
    onclosetag(name, implied) {
      if (inTitle && name === "title") {
        haveTitle = true;
        inTitle = false;
      }
      if (name === "script" || name === "style") {
        // At EOF the parser implies a close. Drop exactly that suffix,
        // including an opener cut inside an attribute.
        if (implied && rawStart >= 0) end = rawStart;
        rawStart = -1;
      }
      depth--;
    },
  });
  parser.end(source);
  const bounded = !tooDeep && elements <= MAX_ELEMENTS;
  const reader = bounded && deepWork <= MAX_DEEP_WORK && pairs <= MAX_READER_PAIRS;
  return {
    html: source.slice(0, end),
    title: titleParts.join("").trim() || undefined,
    bounded,
    reader,
    defuddle: reader && pairs <= MAX_DEFUDDLE_PAIRS,
    turndown: bounded && pairs <= MAX_TURNDOWN_PAIRS,
  };
}

export function exceedsHtmlLimits(html: string): boolean {
  return !inspectHtml(html).bounded;
}

/** A sticky match can only consume the next part of the current prefix.
 * Never restart the search at each space in an indented line. */
function* markdownPrefixes(source: string) {
  const marker = /[ \t]*(?:>|(?:[-*+]|\d{1,9}[.)])(?=[ \t]|$))/y;
  for (const match of source.matchAll(/[^\r\n]+/g)) {
    marker.lastIndex = 0;
    let levels = 0;
    let width = 0;
    while (marker.test(match[0])) {
      levels++;
      width = marker.lastIndex;
    }
    if (levels) yield { start: match.index!, levels, width };
  }
}

/** Marked recursively tokenises quotes and lists before producing HTML.
 * Bound both one-line chains and indentation across lines before calling it. */
export function exceedsMarkdownLimits(markdown: string): boolean {
  let blocks = 0;
  for (const { levels, width } of markdownPrefixes(markdown)) {
    blocks += levels;
    if (levels > MAX_DEPTH || width > MAX_DEPTH * 2 || blocks > MAX_MARKERS) return true;
  }
  return exceedsHtmlLimits(markdown);
}

/** Keep the label in the tool's excerpt even when the quote/list prefix
 * alone would consume the entire output allowance. */
export function flattenMarkdownPrefixes(source: string): string {
  const parts: string[] = [];
  let kept = 0;
  for (const { start, width } of markdownPrefixes(source)) {
    parts.push(source.slice(kept, start));
    kept = start + width;
  }
  parts.push(source.slice(kept));
  return parts.join("");
}

/** Two monotonic passes, like the original pair of replacements. Stop at
 * the first unmatched opener instead of searching its tail again. */
export function stripScriptStyle(html: string): string {
  function strip(source: string, start: RegExp, end: RegExp): string {
    const parts: string[] = [];
    let kept = 0;
    for (let match = start.exec(source); match; match = start.exec(source)) {
      const bracket = source.indexOf(">", start.lastIndex);
      if (bracket < 0) break;
      end.lastIndex = bracket + 1;
      if (!end.test(source)) break;
      parts.push(source.slice(kept, match.index));
      kept = start.lastIndex = end.lastIndex;
    }
    parts.push(source.slice(kept));
    return parts.join("");
  }
  return strip(strip(html, /<script\b/gi, /<\/script>/gi), /<style\b/gi, /<\/style>/gi);
}
