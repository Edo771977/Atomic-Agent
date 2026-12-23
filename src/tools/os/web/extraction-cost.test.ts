import { expect, it, vi } from "vitest";
import { extractHtmlLinks } from "./crawl-links.js";
import { inspectHtml } from "./extraction-limits.js";
import { extractWebContent, extractWebContentAsync } from "./web-fetch-extract.js";

const url = "https://example.org/";
const page = (body: string) => extractWebContent({ url, body, contentType: "text/html", mode: "markdown" });
const header = "<html><head><title>Field notes &amp; examples</title></head><body><article>" +
  "<p>Visible introduction. This is a regular article with enough explanatory prose.</p>";

it.each([
  ["highlighted code", "<pre><code>" + "<span>x </span>".repeat(1_100) + "</code></pre>"],
  ["long table", "<table>" + "<tr><td>value</td></tr>".repeat(1_100) + "</table>"],
  ["20,000 shallow elements", ("<div>" + "<span>x</span>".repeat(199) + "</div>").repeat(100)],
  ["truncated script", "<script>hidden-sentinel"],
  ["truncated style", "<style>hidden-sentinel"],
])("keeps normal extraction for %s", (_, content) => {
  const result = page(header + content);
  expect(result.warning).toBeUndefined();
  expect(result.extractor).toBe("readability");
  expect(result.text).toContain("Visible introduction");
  expect(JSON.stringify(result)).not.toContain("hidden-sentinel");
});

const deep = header + "<div>".repeat(500) +
  '<a href="keep?a=1&amp;b=2">keep</a><a href="/skip" rel="external NOFOLLOW">skip</a><base href="/docs/">';

it("keeps the title when formatting is reduced", () => {
  const result = page(deep);
  expect(result.warning).toMatch(/formatting/i);
  expect(result.title).toBe("Field notes & examples");
});

it("keeps ordered links and honours late directives when formatting is reduced", () => {
  expect(extractHtmlLinks(deep, new URL(url))).toEqual({
    links: [new URL("docs/keep?a=1&b=2", url)], nofollow: false,
  });
  for (const name of ["robots", "atomic-agent"]) {
    const html = deep + `<meta name="${name}" content="noindex, NOFOLLOW">`;
    expect(extractHtmlLinks(html, new URL(url))).toEqual({ links: [], nofollow: true });
  }
});

it("charges siblings to each phase and accepts the last affordable run", () => {
  const shape = (n: number) => inspectHtml("<br>".repeat(n));
  for (const [phase, count] of [["defuddle", 2_191], ["turndown", 4_000], ["reader", 4_899]] as const) {
    expect(shape(count)[phase]).toBe(true);
    expect(shape(count + 1)[phase]).toBe(false);
  }
  expect(inspectHtml("<br>".repeat(1_025)).defuddle).toBe(true);
});

it("falls through to Readability before losing Markdown", async () => {
  const runDefuddle = vi.fn(async () => ({ content: "unexpected" }));
  const body = header + "<strong>Example</strong>" + "<p>text</p>".repeat(2_200);
  const result = await extractWebContentAsync({
    url, body, contentType: "text/html", mode: "markdown", preferred: "defuddle", runDefuddle,
  });
  expect(runDefuddle).not.toHaveBeenCalled();
  expect(result.warning).toMatch(/Defuddle/);
  expect(result.extractor).toBe("readability");
  expect(result.text).toContain("**Example**");
});

it("retains Readability text, title and links when only Turndown costs too much", () => {
  const body = header + '<a href="/more">More</a>' + "<p>text</p>".repeat(4_300);
  const result = page(body);
  expect(result.extractor).toBe("readability");
  expect(result.warning).toMatch(/formatting/i);
  expect(result.title).toBe("Field notes & examples");
  expect(result.text).toContain("Visible introduction");
  expect(extractHtmlLinks(body, new URL(url))).toEqual({ links: [new URL("more", url)], nofollow: false });
});

it("accounts for text at depth independently of shallow siblings", () => {
  const build = (length: number) => header + "<div>".repeat(93) + "x".repeat(length) +
    "</div>".repeat(93) + "<p>note</p>".repeat(2_188);
  expect(inspectHtml(build(20_500))).toMatchObject({ defuddle: true, reader: true, turndown: true });
  const result = page(build(21_000));
  expect(result.warning).toMatch(/formatting/i);
  expect(result.title).toBe("Field notes & examples");
  expect(result.text).toContain("Visible introduction");
});

it("discards all links if robots or URL expansion cannot be checked within budget", () => {
  const link = '<a href="x">next</a>';
  const normal = link + '<meta name="robots" content="index,follow">';
  expect(extractHtmlLinks(normal, new URL(url))).toEqual({ links: [new URL("x", url)], nofollow: false });
  for (const body of [
    link + '<meta name="robots" content="nofoll',
    link + "<div>".repeat(2_049) + '<meta name="robots" content="none">',
    link.repeat(32_769),
    link.repeat(100) + '<base href="/' + "a".repeat(80_000) + '/">',
  ]) {
    expect(extractHtmlLinks(body, new URL(url))).toMatchObject({ links: [], warning: expect.stringMatching(/links/i) });
  }
});

it.each(["script", "style"])("does not expose a self-closing %s in the deep fallback", tag => {
  const result = page(deep + `<${tag} data-type="x"/>hidden-sentinel</${tag}><p>After</p>`);
  expect(result.text).toContain("After");
  expect(JSON.stringify(result)).not.toContain("hidden-sentinel");
});

it("keeps a completed script and drops only the cut raw-text tail before Defuddle", async () => {
  const kept = header + '<script>const s = "<style>";</script><p>After</p>';
  const runDefuddle = vi.fn(async () => ({ content: "After" }));
  const result = await extractWebContentAsync({
    url, body: kept + '<ScRiPt data-test=">">hidden-sentinel', contentType: "text/html",
    mode: "text", preferred: "defuddle", runDefuddle,
  });
  expect(result.warning).toBeUndefined();
  expect(runDefuddle).toHaveBeenCalledWith({ html: kept, url, markdown: false });
});
