import { CRAWL_TOOL_NAME, type CrawlEvidence } from "../os/web/web-crawl-args.js";
import type { ToolContext, ToolRegistry } from "../tool-registry.js";

export type ResearchSources = Pick<ToolRegistry, "has" | "invoke">;
export const MAX_RESEARCH_SOURCES = 5;
const PAGE_CHAR_LIMIT = 6000;

export async function readResearchSource(
  registry: ResearchSources, url: string, ctx: ToolContext,
): Promise<CrawlEvidence | undefined> {
  if (!registry.has(CRAWL_TOOL_NAME) || ctx.toolFilter?.(CRAWL_TOOL_NAME) === false) return;
  let page: CrawlEvidence | undefined;
  ctx.signal.throwIfAborted();
  const result = await registry.invoke(CRAWL_TOOL_NAME, {
    url, maxDepth: 0, maxPages: 1, useSitemap: false, maxCharsPerPage: PAGE_CHAR_LIMIT, extractMode: "text",
  }, {
    ...ctx,
    collectCrawlEvidence: source => {
      // Only a builtin crawl collection can supply evidence. The combined
      // display summary may contain page-like headings from arbitrary HTML.
      if (page === undefined && source.text.trim() !== "") page = source;
    },
  });
  ctx.signal.throwIfAborted();
  return result.status === "ok" ? page : undefined;
}
