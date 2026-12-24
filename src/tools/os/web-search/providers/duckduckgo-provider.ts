import { assertProviderStatus } from "./assert-provider-status.js";
import { WebExtraction } from "../../web/web-extraction.js";
export { parseDuckDuckGoHtml } from "./duckduckgo-html.js";
import { searchHttp } from "../transport/search-http.js";
import { UnparsedSearchError, WebSearchBlockedError } from "../web-search-errors.js";
import type {
  WebSearchHttpDeps,
  WebSearchProvider,
} from "../web-search-provider.js";

const DUCKDUCKGO_HTML_URL = "https://html.duckduckgo.com/html/";

const BOT_CHALLENGE_MARKERS = [
  "g-recaptcha",
  "are you a human",
  "challenge-form",
  "anomaly",
];

export function createDuckDuckGoProvider(
  deps: WebSearchHttpDeps = {},
): WebSearchProvider {
  const extraction = deps.extraction ?? new WebExtraction();
  return {
    name: "duckduckgo",
    async search(options) {
      const url = new URL(DUCKDUCKGO_HTML_URL);
      url.searchParams.set("q", options.query);
      const response = await searchHttp({
        url: url.toString(),
        timeoutMs: options.timeoutMs,
        cwd: options.cwd,
        signal: options.signal,
        headers: { Accept: "text/html,application/xhtml+xml" },
        runCommand: deps.runCommand,
        lookup: deps.lookup,
      });
      assertProviderStatus(response, "duckduckgo", "DuckDuckGo");
      const results = await extraction.search(response.body, options.maxResults, options.signal);
      if (!results) throw new UnparsedSearchError();
      if (results.length === 0 && isBotChallenge(response.body)) {
        throw new WebSearchBlockedError("duckduckgo");
      }
      return results;
    },
  };
}

/**
 * A blocked DDG page has no `.result__a` anchors AND carries a known challenge
 * marker. A genuine 0-result page has neither, so it is NOT flagged (returns
 * `[]` → "No search results."). Mirrors openclaw's ddg-client heuristic.
 */
export function isBotChallenge(html: string): boolean {
  const lower = html.toLowerCase();
  if (lower.includes("result__a")) return false;
  return BOT_CHALLENGE_MARKERS.some((marker) => lower.includes(marker));
}
