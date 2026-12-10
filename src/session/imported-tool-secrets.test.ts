import { afterEach, expect, it, vi } from "vitest";
import { assistantToolCallTurn, renderTurnForPrompt } from "./conversation-turn.js";
import { createTraceRecorder } from "../tracing/trace/trace-recorder.js";
import { replaceConfiguredSecrets } from "../error-reporting/process-secrets.js";
const secret = "InertNight15KnownCredential9q";
afterEach(() => { vi.unstubAllEnvs(); replaceConfiguredSecrets("night15-fixture", []); });
it.each(["os.code.lsp", "app.create", "screen.elements"])("masks known secrets in %s history args and reasoning without altering execution input", tool => {
  vi.stubEnv("OPENAI_API_KEY", secret); const args = { uri: "file:///R:/Project%20with%20spaces/SHORT~1/" + secret + ".ts", html: "<p>" + secret + "</p>", ordinary: "a/b // 1/2 react/jsx-runtime https://example.test" };
  const turn = assistantToolCallTurn({ tool, args, reasoning: "ordinary thought " + secret, at: 1 });
  expect(JSON.stringify(turn)).not.toContain(secret); expect(renderTurnForPrompt(turn)).not.toContain(secret);
  expect(args.html).toContain(secret); expect(JSON.stringify(turn)).toContain(args.ordinary);
});
it("keeps configured masking-only credentials out of history without exporting them", () => {
  replaceConfiguredSecrets("night15-fixture", [{ label: "configured-fixture", value: secret, exact: true }]);
  const turn = assistantToolCallTurn({ tool: "os.code.lsp", args: { query: "ordinary " + secret }, at: 1 });
  expect(JSON.stringify(turn)).not.toContain(secret); expect(process.env.NIGHT15_FIXTURE_KEY).toBeUndefined();
});
it.each(["environment", "configured"])("masks %s secrets in raw completion, tool args and trace metadata before emission", source => {
  if (source === "environment") vi.stubEnv("OPENAI_API_KEY", secret);
  const events: unknown[] = [];
  const recorder = createTraceRecorder({ sessionId: "fixture", emit: event => { events.push(event); }, now: () => 1,
    ...(source === "configured" ? { knownSecrets: () => [{ label: "host-fixture", value: secret, exact: true }] } : {}) });
  recorder.beginSession({ workingDir: "/ordinary", metadata: { nested: { [secret]: secret } } });
  recorder.onAgentEvent({ type: "turn_started", turnIndex: 0 } as never); recorder.onAgentEvent({ type: "step_started", stepIndex: 0 } as never);
  recorder.onAgentEvent({ type: "llm_event", event: { type: "llm_raw_completion", stepIndex: 0, attempt: 0, completion: { content: '<p>' + secret + '</p>', reasoningContent: secret, modelId: "fixture", stop: true, truncated: false, timing: { promptMs: 1, predictedMs: 1, promptTokens: 1, predictedTokens: 1 }, cacheHitTokens: 0, slotId: -1 } } } as never);
  recorder.onAgentEvent({ type: "llm_event", event: { type: "tool_call_parsed", batchIndex: 0, batchSize: 1, call: { tool: "os.code.lsp", args: { uri: "file:///ordinary/" + secret + ".ts" } } } } as never);
  recorder.onAgentEvent({ type: "llm_event", event: { type: "tool_call_executed", batchIndex: 0, batchSize: 1, result: { tool: "os.code.lsp", status: "ok", summary: "ordinary", details: {}, truncated: false } } } as never);
  expect(events.some(event => (event as { type: string }).type === "llm_completion")).toBe(true); expect(events.some(event => (event as { type: string }).type === "tool_invocation")).toBe(true);
  const text = JSON.stringify(events); expect(text).not.toContain(secret); expect(text).toContain("ordinary"); expect(text).toContain("redacted");
});
it("keeps ordinary history object identity, fields and reasoning unchanged", () => {
  const args = { path: "R:/Project with spaces/SHORT~1/file.ts", text: "a/b // 1/2 react/jsx-runtime https://example.test" };
  const turn = assistantToolCallTurn({ tool: "os.code.lsp", args, reasoning: "Ordinary code work", at: 1 });
  expect(turn).toMatchObject({ args, reasoning: "Ordinary code work", at: 1 }); if (turn.kind !== "assistant_tool_call") throw Error("wrong row"); expect(turn.args).toBe(args);
});
