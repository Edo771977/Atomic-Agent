import type { Extractor } from "./extractor-types.js";

export interface DocExtractorClient {
  extract(source: Buffer | string): Promise<{ getBody(): string }>;
}

// File-backed clients can supply their own adapter. Production always passes
// bytes: termination of a worker cannot be relied on to run a finally block.
export function createDocExtractor(
  loadClient: () => Promise<DocExtractorClient>,
  prepare?: (data: Buffer) => Promise<{ path: string; cleanup: () => Promise<void> }>,
): Extractor {
  return async ({ data }) => {
    const client = await loadClient();
    const source = await prepare?.(data);
    try {
      const doc = await client.extract(source?.path ?? data);
      const text = doc.getBody()
        .replace(/\r\n/g, "\n")
        .replace(/\r/g, "\n")
        .replace(/\n{3,}/g, "\n\n")
        .trim();
      return { format: "doc", text, warnings: [] };
    } finally {
      await source?.cleanup().catch(() => undefined);
    }
  };
}

export const docExtractor = createDocExtractor(async () => {
  const { default: WordExtractor } = await import("word-extractor");
  return new WordExtractor();
});
