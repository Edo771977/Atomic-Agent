import { Parser } from "htmlparser2";
import { readBoundedHtmlText } from "../read-document/extractors/html-plain-text.js";

// Main-content scoring repeatedly walks ancestors. Markdown conversion also
// revisits siblings. Neither cost is bounded by the response byte cap alone.
const MAX_DEPTH = 96;
const MAX_ELEMENTS = 16_000;
const MAX_SIBLINGS = 1_024;
const MAX_PLAIN = 500_000;
const HIDDEN = new Set(["script", "style", "noscript", "head", "nav", "footer"]);

export const REDUCED = "Formatting reduced to plain text because the page exceeded extraction limits.";

export function plainPage(source: string): string {
  const { text, cut } = readBoundedHtmlText(source, HIDDEN, MAX_PLAIN);
  return (text || "[No visible text in the bounded page excerpt.]") + (cut ? "\n[truncated]" : "");
}

/** No DOM. The parser's internal stack and our counters stay bounded even
 * on unmatched closes. Count implied HTML closes, including void elements. */
export function exceedsHtmlLimits(html: string): boolean {
  const siblings = [0];
  let depth = 0;
  let elements = 0;
  let exceeded = false;
  const stop = () => { exceeded = true; parser.pause(); };
  const parser: Parser = new Parser({
    onopentag() {
      if (exceeded) return;
      if (++elements > MAX_ELEMENTS || ++siblings[depth]! > MAX_SIBLINGS || ++depth > MAX_DEPTH) {
        stop();
        return;
      }
      siblings[depth] = 0;
    },
    onclosetag(name, implied) {
      if (exceeded) return;
      // Raw text swallows every further opener up to EOF. Never retry
      // extraction on that tail or surface it as visible text.
      if (implied && (name === "script" || name === "style")) stop();
      depth--;
    },
  }, { decodeEntities: false });
  parser.end(html);
  return exceeded;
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
    if (levels > MAX_DEPTH || width > MAX_DEPTH * 2 || blocks > MAX_ELEMENTS) return true;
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
