import type { SseWriter } from "./request-context.js";
import type { OfficePublicationScope } from "../tools/os/office/office-publication.js";
import { MAX_PROGRESS_BYTES, MAX_PROGRESS_EVENTS } from "../tools/os/pptx/pptx-slide-progress.js";

export interface PptxProgressFrames {
  flushCall(stepIndex: number, batchIndex: number): void;
  close(): void;
}

/** One opt-in request owns this bounded, best-effort drain. The writer never
 * calls a transport/host callback and never waits for a slow progress consumer.
 * Backpressure or an unsafe envelope retires previews, not the actual write.
 */
export function createPptxProgressFrames(
  sse: SseWriter,
  context: { id: string; created: number; sessionId: string },
  scope: OfficePublicationScope,
  mask: (text: string) => string,
): PptxProgressFrames {
  let stopped = false, bytes = 0;
  const close = (): void => { stopped = true; clearInterval(timer); };
  const drain = (limit: number, call?: { stepIndex: number; batchIndex: number }): void => {
    if (stopped) return;
    try {
      if (sse.closed || [context.id, context.sessionId].some(text => Buffer.byteLength(text) > 1024 || mask(text) !== text)) { close(); return; }
      for (const update of scope.takeSlides(limit, call)) {
        const frame = { object: "atomic.tool_update", id: context.id, created: context.created,
          session_id: context.sessionId, call_id: `${update.stepIndex}:${update.batchIndex}`,
          tool: "os.fs.write_pptx", fraction: update.fraction, elapsed_ms: update.elapsedMs,
          label: update.label, slide: update.slide };
        const size = Buffer.byteLength(JSON.stringify(frame));
        if (size > 4096 || bytes + size > MAX_PROGRESS_BYTES) { close(); return; }
        bytes += size;
        if (!sse.writeEvent("tool_update", frame)) { close(); return; }
      }
    } catch { close(); /* Never log private payloads or interfere with publication. */ }
  };
  const timer = setInterval(() => drain(8), 25);
  timer.unref();
  return { close, flushCall: (stepIndex, batchIndex) => drain(MAX_PROGRESS_EVENTS, { stepIndex, batchIndex }) };
}
