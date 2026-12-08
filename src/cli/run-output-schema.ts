/** #2001 slice 3: deterministic final-answer validation; no repair inference. */
import { closeSync, fstatSync, openSync, readSync, realpathSync, statSync } from "node:fs";
import { resolve } from "node:path";
import { isInside } from "../approval/fanout-scope.js";
import { assertSupportedJsonSchema } from "../llm/provider/openai/json-schema-support.js";
import { validateJsonSchemaValue } from "../llm/provider/openai/coerce-json-schema-value.js";

export const OUTPUT_SCHEMA_MAX_BYTES = 16_000;
export type OutputSchema = Record<string, unknown>;
export type LoadedOutputSchema = { ok: true; schema: OutputSchema } | { ok: false; error: string };
const invalid = (): LoadedOutputSchema => ({ ok: false, error: "--output-schema requires a supported JSON schema (at most 16000 UTF-8 bytes), inline or in a regular file inside --cwd." });
function bounded(value: unknown, depth = 0, budget = { nodes: 0 }): boolean {
  if (++budget.nodes > 2000 || depth > 24) return false;
  if (value === null || typeof value !== "object") return true;
  return Object.values(value).every(v => bounded(v, depth + 1, budget));
}
export function loadOutputSchema(value: string, workingDir: string): LoadedOutputSchema {
  try {
    let text: string;
    if (value.trimStart().startsWith("{")) text = value;
    else {
      const root = realpathSync.native(workingDir), path = realpathSync.native(resolve(workingDir, value));
      if (!isInside(root, path)) return invalid();
      const fd = openSync(path, "r");
      try {
        const info = fstatSync(fd), current = statSync(path);
        if (!info.isFile() || info.size > OUTPUT_SCHEMA_MAX_BYTES || info.dev !== current.dev || info.ino !== current.ino) return invalid();
        const bytes = Buffer.alloc(OUTPUT_SCHEMA_MAX_BYTES + 1);
        const count = readSync(fd, bytes, 0, bytes.length, 0);
        if (count > OUTPUT_SCHEMA_MAX_BYTES) return invalid();
        text = new TextDecoder("utf-8", { fatal: true }).decode(bytes.subarray(0, count));
      } finally { closeSync(fd); }
    }
    if (Buffer.byteLength(text) > OUTPUT_SCHEMA_MAX_BYTES) return invalid();
    const schema: unknown = JSON.parse(text);
    if (schema === null || typeof schema !== "object" || Array.isArray(schema) || !bounded(schema)) return invalid();
    assertSupportedJsonSchema(schema as OutputSchema);
    return { ok: true, schema: schema as OutputSchema };
  } catch { return invalid(); }
}
// The answer has its own byte/depth ceilings; schema complexity is unrelated to row count.
function answerDepthAllowed(value: unknown): boolean {
  const pending: { value: unknown; depth: number }[] = [{ value, depth: 0 }];
  while (pending.length) {
    const item = pending.pop()!;
    if (item.depth > 256) return false;
    if (item.value !== null && typeof item.value === "object") {
      for (const child of Object.values(item.value)) pending.push({ value: child, depth: item.depth + 1 });
    }
  }
  return true;
}
export type StructuredOutcome = { ok: true; value: unknown } | { ok: false; error: string };
export function settleStructuredAnswer(reply: string | null, schema: OutputSchema): StructuredOutcome {
  try {
    if (reply === null || Buffer.byteLength(reply) > 4 * 1024 * 1024) throw Error();
    const value: unknown = JSON.parse(reply);
    if (!answerDepthAllowed(value) || !validateJsonSchemaValue(value, schema)) throw Error();
    return { ok: true, value };
  } catch { return { ok: false, error: "The final answer does not match the output schema." }; }
}
