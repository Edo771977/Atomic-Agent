import { expect, it } from "vitest";
import { buildStreamEventHook } from "./openai-chat-completions.js";
it("does not give a public tool_progress object authority to emit PPTX content", () => {
  const written: unknown[] = [];
  const sse = { closed: false, writeEvent: (_: unknown, value: unknown) => { written.push(value); return true; } };
  const env = { completionId: "test", created: 0, session: { id: "s" }, request: { model: "test", extensionsEnabled: true } };
  buildStreamEventHook(sse as never, env as never)({ type: "tool_progress", tool: "os.fs.write_pptx", label: "private-sentinel", fraction: 1,
    elapsedMs: 1, slide: { title: "private-sentinel", index: 0, count: 1, layout: "title", bullets: [], moved: 0, theme: "light" } } as never);
  expect(written).toEqual([]);
});
