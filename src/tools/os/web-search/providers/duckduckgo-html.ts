import { exceedsHtmlLimits } from "../../web/extraction-limits.js";
import { parseHTML } from "linkedom";
import type { WebSearchResult } from "../web-search-provider.js";

interface QueryableElement {
  textContent: string | null;
  getAttribute(name: string): string | null;
  querySelector(selector: string): QueryableElement | null;
}

export function parseDuckDuckGoHtml(
  html: string,
  maxResults: number,
): WebSearchResult[] {
  if (exceedsHtmlLimits(html)) throw new Error("DuckDuckGo results not parsed. Page exceeded extraction limits.");
  const { document } = parseHTML(html);
  const results: WebSearchResult[] = [];
  const nodes = Array.from(
    document.querySelectorAll(".result"),
  ) as QueryableElement[];
  for (const node of nodes) {
    const link = node.querySelector(".result__a");
    if (!link) continue;
    const title = cleanText(link.textContent ?? "");
    const href = normaliseDuckDuckGoHref(link.getAttribute("href"));
    if (!title || !href) continue;
    const snippet = cleanText(
      node.querySelector(".result__snippet")?.textContent ?? "",
    );
    results.push({ title, url: href, snippet });
    if (results.length >= maxResults) break;
  }
  return results;
}

function normaliseDuckDuckGoHref(raw: string | null): string | null {
  if (!raw) return null;
  try {
    const url = new URL(raw, "https://duckduckgo.com");
    const redirected = url.searchParams.get("uddg");
    if (redirected) return redirected;
    if (url.hostname.endsWith("duckduckgo.com")) return null;
    return url.toString();
  } catch {
    return null;
  }
}

function cleanText(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}
