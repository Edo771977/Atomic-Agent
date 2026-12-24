import { parentPort, workerData } from "node:worker_threads";
import type { DocumentJob } from "./document-extraction.js";
import { emlExtractor, mboxExtractor } from "./extractors/email-extractor.js";
import { htmlExtractor } from "./extractors/html-extractor.js";
import { InvalidMessage, msgExtractor } from "./extractors/msg-extractor.js";

const extractors = { html: htmlExtractor, eml: emlExtractor, mbox: mboxExtractor, msg: msgExtractor };

async function execute({ format, data, ...options }: DocumentJob) {
  try {
    const extract = format === "epub"
      ? (await import("./extractors/epub-extractor.js")).epubExtractor : extractors[format];
    return await extract({
      ...options, data: Buffer.from(data.buffer), sourcePath: "",
      onExcerpt: text => parentPort!.postMessage({ excerpt: text.slice(0, 16_384) }),
    });
  } catch (error) {
    // Only the compound file reader's diagnostic can cross this boundary.
    if (error instanceof InvalidMessage && typeof error.cause === "string") {
      return { invalidMsg: error.cause };
    }
    return undefined;
  }
}

execute(workerData).then(result => parentPort!.postMessage({ result }));
