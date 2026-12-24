import { parentPort, workerData } from "node:worker_threads";
import { parseDuckDuckGoHtml } from "../web-search/providers/duckduckgo-html.js";
import { extractPageLinks, parseSitemap } from "./crawl-links.js";
import { isAllowedByRobots } from "./robots-txt.js";
import { type DefuddleRunner, extractWebContent, extractWebContentAsync } from "./web-fetch-extract.js";
import { pageExcerpt } from "./extraction-limits.js";
import type { ExtractionJob } from "./web-extraction.js";

// No transport, application configuration, inherited environment or page scripts.
globalThis.fetch = () => Promise.reject(new Error("Offline extraction"));

const customRunner: DefuddleRunner = input => new Promise(resolve => {
  parentPort!.once("message", resolve);
  parentPort!.postMessage({ defuddle: input });
});

async function execute(job: ExtractionJob) {
  switch (job.kind) {
    case "search": return parseDuckDuckGoHtml(job.body, job.maxResults);
    case "sitemap": return parseSitemap(job.body);
    case "robots": return job.urls.map(url => isAllowedByRobots(job.policy, new URL(url)));
    case "page": {
      parentPort!.postMessage({ excerpt: pageExcerpt(job.body) });
      const content = job.preferred
        ? await extractWebContentAsync({ ...job, runDefuddle: job.customRunner ? customRunner : undefined })
        : extractWebContent(job);
      if (!job.links) return { content };
      parentPort!.postMessage({ content });
      const parsed = extractPageLinks(job.body, job.contentType ?? "", new URL(job.url));
      return { content, links: { ...parsed, links: parsed.links.map(link => link.href) } };
    }
  }
}

execute(workerData).then(
  result => parentPort!.postMessage({ result }),
  () => parentPort!.postMessage({ result: undefined }),
);
