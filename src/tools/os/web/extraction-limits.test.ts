import { expect, it, vi } from "vitest";
import { parseDuckDuckGoHtml } from "../web-search/providers/duckduckgo-provider.js";
import { extractPageLinks } from "./crawl-links.js";
import { exceedsHtmlLimits, stripScriptStyle } from "./extraction-limits.js";
import { convertHtmlToText } from "./html-to-text.js";
import { extractWebContent, extractWebContentAsync } from "./web-fetch-extract.js";

const url = "https://example.org/";
const visible = '<p>Visible &amp; readable</p><script>hidden-sentinel</script>';
const nested = (n: number) => "<div>".repeat(n) + visible + "</div>".repeat(n);
const html = { url, contentType: "text/html", mode: "text" } as const;

it("accepts the boundaries and rejects one additional element or level", () => {
  const block = "<div>" + "<br>".repeat(999) + "</div>";
  for (const [body, extra] of [
    [block.repeat(60), "<hr>"],
    ["<div>".repeat(96), "<div>"],
  ] as const) {
    expect(exceedsHtmlLimits(body)).toBe(false);
    expect(exceedsHtmlLimits(body + extra)).toBe(true);
  }
});

it("removes complete script and style regions without rescanning unmatched tails", () => {
  const tail = "<script>".repeat(40_000);
  expect(stripScriptStyle("a<ScRiPt defer>hidden</SCRIPT>b<style>hidden</style>c" + tail))
    .toBe("abc" + tail);
});

it.each([
  [nested(97), false], [nested(20_000), true],
  [visible + "<br>".repeat(60_000), false],
  [visible + "<p>x</p>".repeat(60_000), false],
] as const)("keeps visible text and reports skipped parsing, case %#", async (body, skipLinks) => {
  const runDefuddle = vi.fn(async () => ({ content: "unexpected" }));
  for (const mode of ["text", "markdown"] as const) {
    for (const preferred of ["defuddle", "readability"] as const) {
      const result = await extractWebContentAsync({ ...html, mode, body, preferred, runDefuddle });
      expect(result).toMatchObject({ extractor: "basic", warning: expect.stringMatching(/formatting/i) });
      expect(result.text).toContain("Visible & readable");
      expect(JSON.stringify(result)).not.toContain("hidden-sentinel");
    }
  }
  expect(runDefuddle).not.toHaveBeenCalled();
  const parsed = extractPageLinks(body, html.contentType, new URL(url));
  if (skipLinks) {
    expect(parsed).toMatchObject({ links: [], warning: expect.stringMatching(/links/i) });
  } else {
    expect(parsed).toEqual({ links: [], nofollow: false });
  }
  expect(() => parseDuckDuckGoHtml(body, 5)).toThrow(/results.*limit/i);
});

it.each(["script", "style"])("discards a long unterminated %s suffix before every extractor", async tag => {
  const body = visible + ("<" + tag + ">hidden-sentinel").repeat(20_000);
  const runDefuddle = vi.fn(async () => ({ content: "ordinary" }));
  const result = await extractWebContentAsync({ ...html, body, preferred: "defuddle", runDefuddle });
  expect(result).toEqual({ text: "ordinary", extractor: "defuddle", title: undefined });
  expect(runDefuddle).toHaveBeenCalledWith({ html: visible, url, markdown: false });
  expect(convertHtmlToText(body)).toBe("Visible & readable");
  expect(extractPageLinks(body, html.contentType, new URL(url))).toEqual({ links: [], nofollow: false });
  expect(parseDuckDuckGoHtml(body, 5)).toEqual([]);
});

it("protects the direct converter and HTML embedded in Markdown", () => {
  expect(convertHtmlToText(nested(20_000))).toBe("Visible & readable");
  expect(extractWebContent({ ...html, contentType: "text/markdown", body: nested(500) }))
    .toMatchObject({ text: "Visible & readable", warning: expect.any(String) });
});

it.each(["> ".repeat(5_000), "- ".repeat(5_000),
  Array.from({ length: 200 }, (_, i) => "  ".repeat(i) + "- item\n").join(""),
])("checks Markdown before rendering, case %#", prefix => {
  const body = prefix + "Visible";
  const contentType = "text/markdown";
  const result = extractWebContent({ ...html, body, contentType });
  expect(result).toMatchObject({ warning: expect.stringMatching(/formatting/i) });
  expect(result.text).toContain("Visible");
  expect(result.text.slice(0, 100)).toMatch(/Visible|item/);
  expect(extractPageLinks(body, contentType, new URL(url))).toHaveProperty("warning");
});

it("accepts ordinary scripts, nested lists, search results and links", async () => {
  const body = '<html><body>' + visible + '<style>.x{}</style><div class="result">' +
    '<a class="result__a" href="https://example.org/">Link</a></div></body></html>';
  const runDefuddle = vi.fn(async () => ({ content: "ordinary" }));
  expect(await extractWebContentAsync({ ...html, body, preferred: "defuddle", runDefuddle }))
    .toMatchObject({ text: "ordinary", extractor: "defuddle" });
  expect(extractPageLinks(body, html.contentType, new URL(url)).links).toEqual([new URL(url)]);
  expect(parseDuckDuckGoHtml(body, 5)).toHaveLength(1);
  const md = extractWebContent({ ...html, body: "> - one\n>   - two", contentType: "text/markdown" });
  expect(md.text).toContain("two");
  expect(md).not.toHaveProperty("warning");
});
