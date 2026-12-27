import { hash } from "node:crypto";
import type { ExtractResult } from "./extractors/extractor-types.js";

const MAX_RECORDS = 16;
const MAX_CACHED_UNITS = 2 * 1024 * 1024;
const MAX_METADATA_BYTES = 64 * 1024;

export class DocumentPositions {
  private readonly versions = new Map<string, string>();
  private last?: { version: string; result: ExtractResult };

  version(key: string) { return this.versions.get(key); }

  cached(version: string) {
    if (this.last?.version !== version) return undefined;
    const { text, ...metadata } = this.last.result;
    return { ...structuredClone(metadata), text };
  }

  remember(key: string, version: string, result: ExtractResult) {
    this.versions.delete(key);
    this.versions.set(key, version);
    if (this.versions.size > MAX_RECORDS) this.versions.delete(this.versions.keys().next().value!);
    if (this.last?.version === version) return;
    this.last = undefined;
    const { text, ...metadata } = result;
    if (text.length <= MAX_CACHED_UNITS && Buffer.byteLength(JSON.stringify(metadata)) <= MAX_METADATA_BYTES) {
      // Do not retain a much larger backing string through a sliced prefix.
      this.last = { version, result: { ...structuredClone(metadata), text: Buffer.from(text, "utf16le").toString("utf16le") } };
    }
  }
}

export function digest(value: unknown): string {
  return hash("sha256", JSON.stringify(value));
}

// A model-supplied position can land in a marker. Round it back to the
// opening bracket, just as for a display cut. Never split a surrogate.
export function safeBoundary(text: string, index: number): number {
  if (index > 0 && /[\uD800-\uDBFF]/.test(text.charAt(index - 1))) index--;
  const start = text.lastIndexOf("[redacted:", index);
  if (start >= 0 && start < index) {
    const end = text.indexOf("]", start);
    if (end >= index) return start;
  }
  return index;
}

export function codePoints(text: string): number {
  return text.length - (text.match(/[\uD800-\uDBFF][\uDC00-\uDFFF]/g)?.length ?? 0);
}

export function locate(text: string, offset: number) {
  let index = 0;
  let points = 0;
  while (points < offset && index < text.length) {
    index += text.codePointAt(index)! > 0xffff ? 2 : 1;
    points++;
  }
  const start = safeBoundary(text, index);
  return { start, points: points - codePoints(text.slice(start, index)) };
}

export const OMITTED_TEXT_NOTICE =
  "\n… [truncated] The original document continues. This reader cannot extract more text.";
