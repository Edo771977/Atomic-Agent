import { createHash } from "node:crypto";
import { relative, resolve, sep } from "node:path";

/** Path and source fingerprint displayed with a preview. This key is never an approval. */
export function projectCommandKey(workingDir: string, file: string, text: string): string {
  const path = relative(resolve(workingDir), file).split(sep).join("/");
  return `${path}#${createHash("sha256").update(text, "utf8").digest("hex").slice(0, 16)}`;
}
