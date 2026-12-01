import { afterEach, expect, it, vi } from "vitest";
import { createOfficePublicationScope } from "../tools/os/office/office-publication.js";
import { layoutSlide } from "../tools/os/pptx/pptx-layout.js";
import { parseDeckSpec } from "../tools/os/pptx/pptx-spec.js";
import { createPptxProgressFrames } from "./pptx-progress-frames.js";
import type { SseWriter } from "./request-context.js";

afterEach(() => vi.useRealTimers());
const binding = { sessionId: "s", tool: "os.fs.write_pptx", stepIndex: 2, batchIndex: 1, signal: new AbortController().signal };
function fixture(write: SseWriter["writeEvent"] = () => true, mask = (text: string) => text) {
  const scope = createOfficePublicationScope("s", () => true, mask);
  const call = scope.forCall(binding)!;
  const deck = parseDeckSpec({ path: "test.pptx", slides: [{ title: "First" }, { title: "Second" }] });
  for (let i = 0; i < 2; i++) call.collectSlide(layoutSlide(deck.slides[i]!), i, deck);
  const sse = { closed: false, writeEvent: write } as SseWriter;
  const frames = createPptxProgressFrames(sse, { id: "cmpl", created: 0, sessionId: "s" }, scope, mask);
  return { scope, call, frames, sse };
}

it("does not drain before approval and binds each frame to the completion and real call", () => {
  vi.useFakeTimers(); const written: unknown[] = [];
  const f = fixture((name, value) => { expect(name).toBe("tool_update"); written.push(value); return true; });
  try {
    vi.advanceTimersByTime(50); expect(written).toEqual([]);
    f.call.approveSlides(); f.frames.flushCall(9, 9); expect(written).toEqual([]);
    vi.advanceTimersByTime(25); expect(written).toHaveLength(2);
    expect(written).toMatchObject([{ id: "cmpl", session_id: "s", call_id: "2:1", slide: { index: 0 } }, { slide: { index: 1 } }]);
    f.frames.flushCall(2, 1); expect(written).toHaveLength(2);
  } finally { f.frames.close(); }
  expect(vi.getTimerCount()).toBe(0);
});

it.each(["backpressure", "throw", "closed", "masked", "finished"])("retires previews without blocking or failing the writer after %s", mode => {
  vi.useFakeTimers(); let writes = 0;
  const f = fixture(() => { writes++; if (mode === "throw") throw new Error("private transport failure"); return mode !== "backpressure"; },
    text => mode === "masked" && text === "cmpl" ? "[redacted]" : text);
  f.call.approveSlides();
  if (mode === "closed") Object.assign(f.sse, { closed: true });
  if (mode === "finished") f.scope.finishCall(2, 1);
  try { expect(() => f.frames.flushCall(2, 1)).not.toThrow(); vi.advanceTimersByTime(100); }
  finally { f.frames.close(); }
  expect(writes).toBe(mode === "backpressure" || mode === "throw" ? 1 : 0);
  expect(vi.getTimerCount()).toBe(0);
});

it("does not let one request drain another request's queue", () => {
  const a: unknown[] = [], b: unknown[] = [];
  const one = fixture((_n, value) => { a.push(value); return true; });
  const two = fixture((_n, value) => { b.push(value); return true; });
  try {
    one.call.approveSlides(); two.frames.flushCall(2, 1); expect(b).toEqual([]);
    one.frames.flushCall(2, 1); expect(a).toHaveLength(2);
    two.call.approveSlides(); two.frames.flushCall(2, 1); expect(b).toHaveLength(2);
  } finally { one.frames.close(); two.frames.close(); }
});
