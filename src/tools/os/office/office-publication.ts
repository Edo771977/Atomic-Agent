import { isAbsolute } from "node:path";
import type { CompressedToolResult } from "../../../compressor/result-compressor.js";
import type { ToolContext } from "../../tool-registry.js";

const seal = Symbol("office publication");
const writers = new Set(["os.fs.docx", "os.fs.xlsx", "os.fs.write_pptx"]);
export const isOfficeWriter = (tool: string): boolean => writers.has(tool);
export interface OfficeFile { path: string; change: "created" | "updated" }
interface CallBinding { sessionId: string; tool: string; stepIndex: number; batchIndex: number; signal: AbortSignal }
export interface OfficePublicationCall {
  /** Called only by builtin writers after their successful publication. */
  attach(result: CompressedToolResult, path: string, change: OfficeFile["change"]): CompressedToolResult;
}
export interface OfficePublicationScope {
  forCall(binding: CallBinding): OfficePublicationCall | undefined;
  frame(result: CompressedToolResult, stepIndex: number, batchIndex: number): { office_file?: OfficeFile };
  close(): void;
}

/** Request-owned capability, passed explicitly through the existing FIFO/dispatch.
 * Only opaque tokens cross result spreads; neither paths nor authority serialize.
 * No file reads, grants, process-global session maps or provider wire fields.
 */
export function createOfficePublicationScope(sessionId: string, mayEmit: () => boolean, mask: (path: string) => string): OfficePublicationScope {
  let closed = false;
  let receipts = new WeakMap<object, CallBinding & OfficeFile>();
  const calls = new Map<string, object>();
  const active = (): boolean => { try { return !closed && mayEmit(); } catch { return false; } };
  return {
    close() { closed = true; receipts = new WeakMap(); calls.clear(); },
    forCall(binding) {
      if (!writers.has(binding.tool) || binding.sessionId !== sessionId || !active()) return;
      const token = Object.freeze({});
      const key = `${binding.stepIndex}:${binding.batchIndex}`;
      calls.set(key, token);
      let recorded = false;
      return { attach(result, path, change) {
        if (recorded || !active() || binding.signal.aborted || result.status !== "ok" || result.tool !== binding.tool) return result;
        recorded = true;
        receipts.set(token, { ...binding, path, change });
        Object.defineProperty(result, seal, { value: token, enumerable: true });
        return result;
      } };
    },
    frame(result, stepIndex, batchIndex) {
      const token = (result as CompressedToolResult & { [seal]?: object })[seal];
      if (token === undefined || !active()) return {};
      const receipt = receipts.get(token);
      const key = `${stepIndex}:${batchIndex}`;
      if (!receipt || receipt.tool !== result.tool || receipt.stepIndex !== stepIndex || receipt.batchIndex !== batchIndex || calls.get(key) !== token) return {};
      receipts.delete(token!);
      calls.delete(key);
      if (receipt.signal.aborted || result.status !== "ok" || result.details?.cancelled === true || result.details?.approvalDenied === true
        || result.approvals?.some(approval => approval.verdict === "denied")) return {};
      const { path, change } = receipt;
      // A masked path would point at a different file: omit the metadata.
      if (typeof path !== "string" || Buffer.byteLength(path) > 4096 || !isAbsolute(path)
        || /[\x00-\x1f\x7f]/.test(path) || Buffer.from(path).toString("utf8") !== path
        || (change !== "created" && change !== "updated")) return {};
      try { if (mask(path) !== path) return {}; } catch { return {}; }
      return { office_file: { path, change } };
    },
  };
}

/** Metadata about completed IO, never a request to read/trust the file. */
export function recordOfficePublication(result: CompressedToolResult, ctx: ToolContext, path: string, change: OfficeFile["change"]): CompressedToolResult {
  return ctx.signal.aborted ? result : ctx.officePublication?.attach(result, path, change) ?? result;
}
