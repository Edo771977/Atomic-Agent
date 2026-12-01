import { isAbsolute } from "node:path";
import type { CompressedToolResult } from "../../../compressor/result-compressor.js";
import type { ToolContext } from "../../tool-registry.js";
import type { LaidOutSlide } from "../pptx/pptx-layout.js";
import type { PptxDeckSpec } from "../pptx/pptx-spec.js";
import {
  captureSlideProgress, projectSlideProgress, slideProgressLabel,
  MAX_PROGRESS_EVENTS, MAX_RAW_PROGRESS_BYTES, MAX_PROGRESS_BYTES, MAX_SLIDE_BYTES,
  type PptxProgressUpdate, type PptxSlideProgress,
} from "../pptx/pptx-slide-progress.js";

const seal = Symbol("office publication");
const writers = new Set(["os.fs.docx", "os.fs.xlsx", "os.fs.write_pptx"]);
export const isOfficeWriter = (tool: string): boolean => writers.has(tool);
export interface OfficeFile { path: string; change: "created" | "updated" }
interface CallBinding { sessionId: string; tool: string; stepIndex: number; batchIndex: number; signal: AbortSignal }
export interface OfficePublicationCall {
  collectSlide(laid: LaidOutSlide, index: number, spec: Pick<PptxDeckSpec, "slides" | "theme" | "accentColor">): void;
  approveSlides(): void;
  /** Called only by builtin writers after their successful publication. */
  attach(result: CompressedToolResult, path: string, change: OfficeFile["change"]): CompressedToolResult;
}
export interface OfficePublicationScope {
  takeSlides(limit?: number, call?: { stepIndex: number; batchIndex: number }): PptxProgressUpdate[];
  finishCall(stepIndex: number, batchIndex: number): void;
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
  let queue: { token: object; binding: CallBinding; raw: PptxSlideProgress; elapsedMs: number }[] = [];
  const approved = new WeakSet<object>();
  let events = 0, rawBytes = 0, wireBytes = 0;
  const close = (): void => { closed = true; receipts = new WeakMap(); calls.clear(); queue = []; };
  const active = (): boolean => {
    try { if (!closed && mayEmit()) return true; } catch { /* fail closed */ }
    // A revoked/birth-mismatched/withheld turn cannot later resurrect its queue.
    close();
    return false;
  };
  return {
    close,
    finishCall(stepIndex, batchIndex) {
      const key = `${stepIndex}:${batchIndex}`;
      calls.delete(key);
      queue = queue.filter(entry => entry.binding.stepIndex !== stepIndex || entry.binding.batchIndex !== batchIndex);
    },
    takeSlides(limit = 8, call) {
      const out: PptxProgressUpdate[] = [];
      if (!active()) return out;
      const cap = Number.isSafeInteger(limit) ? Math.max(0, Math.min(MAX_PROGRESS_EVENTS, limit)) : 0;
      const keep: typeof queue = [];
      for (const entry of queue) {
        const key = `${entry.binding.stepIndex}:${entry.binding.batchIndex}`;
        if (entry.binding.signal.aborted || calls.get(key) !== entry.token) continue;
        if (!approved.has(entry.token) || out.length >= cap
          || (call && (call.stepIndex !== entry.binding.stepIndex || call.batchIndex !== entry.binding.batchIndex))) {
          keep.push(entry); continue;
        }
        try {
          const slide = projectSlideProgress(entry.raw, mask);
          const update = { stepIndex: entry.binding.stepIndex, batchIndex: entry.binding.batchIndex, fraction: (slide.index + 1) / slide.count,
            elapsedMs: entry.elapsedMs, label: slideProgressLabel(slide), slide };
          const bytes = Buffer.byteLength(JSON.stringify(update));
          if (bytes > MAX_SLIDE_BYTES || wireBytes + bytes > MAX_PROGRESS_BYTES) continue;
          wireBytes += bytes; out.push(update);
        } catch { /* An unsafe/unrepresentable preview is omitted, never logged. */ }
      }
      queue = keep;
      return out;
    },
    forCall(binding) {
      if (!writers.has(binding.tool) || binding.sessionId !== sessionId || !active()) return;
      const token = Object.freeze({});
      const key = `${binding.stepIndex}:${binding.batchIndex}`;
      calls.set(key, token);
      const started = performance.now();
      let nextIndex = 0, slideCount = 0;
      let recorded = false;
      return {
        collectSlide(laid, index, spec) {
          if (closed || binding.tool !== "os.fs.write_pptx" || recorded || events >= MAX_PROGRESS_EVENTS || binding.signal.aborted
            || calls.get(key) !== token || index !== nextIndex) return;
          try {
            const raw = captureSlideProgress(laid, index, spec);
            if (slideCount !== 0 && raw.count !== slideCount) return;
            slideCount = raw.count;
            const bytes = Buffer.byteLength(JSON.stringify(raw));
            if (bytes > 65536 || rawBytes + bytes > MAX_RAW_PROGRESS_BYTES) return;
            rawBytes += bytes; events += 1; nextIndex += 1;
            queue.push({ token, binding, raw, elapsedMs: Math.max(0, Math.min(86_400_000, Math.round(performance.now() - started))) });
          } catch { /* No external observers/callbacks or raw diagnostics. */ }
        },
        approveSlides() {
          // Producer operations are bounded memory work: fresh authorization and
          // masking happen in the HTTP drain, never through callbacks in build.
          if (!closed && calls.get(key) === token && !binding.signal.aborted) approved.add(token);
        },
        attach(result, path, change) {
          if (recorded || !active() || binding.signal.aborted || result.status !== "ok" || result.tool !== binding.tool) return result;
          recorded = true;
          receipts.set(token, { ...binding, path, change });
          Object.defineProperty(result, seal, { value: token, enumerable: true });
          return result;
        },
      };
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
