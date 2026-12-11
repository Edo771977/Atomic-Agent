import { mkdtemp, mkdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ApprovalGate } from "../approval/approval-gate.js";
import { buildOsFsWriteTool } from "../tools/os/fs/fs-write.js";
import { buildOsFsEditTool } from "../tools/os/fs/fs-edit.js";
import { runtimeKnownSecrets } from "../runtime/runtime-known-secrets.js";
import { maskKnownSecretsDeep } from "../error-reporting/secret-detector.js";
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

it.each([
  ['fixture.ts', 'export const apiKey = "test-fixture-key-123";\n'],
  ['compose.yaml', 'services:\n  db:\n    password: "dev-password-123"\n'],
  ['dsn.txt', 'postgres://app:devpass123@localhost:5432/fixture\n'],
])("preserves ordinary %s source in history for real rewrite and subsequent edit", async (file, original) => {
  const root = await mkdtemp(join(tmpdir(), "history ordinary "));
  try {
    const cwd = join(root, "nested project with spaces"); await mkdir(cwd);
    const gate = new ApprovalGate({ level: 1, emit: req => gate.resolve({ approvalId: req.approvalId, approved: true }) });
    const ctx = { sessionId: "history", workingDir: cwd, stepIndex: 0, signal: new AbortController().signal };
    const args = { path: file, content: original };
    const write = buildOsFsWriteTool({ approvals: gate, approvalRequired: true });
    await write.run(args, ctx);
    const turn = assistantToolCallTurn({ tool: "os.fs.write", args, reasoning: original, knownSecrets: [], at: 1 });
    if (turn.kind !== "assistant_tool_call") throw Error("wrong row");
    expect(turn.args).toBe(args); expect(turn.reasoning).toBe(original);
    await write.run(turn.args, ctx); expect(await readFile(join(cwd, file), "utf8")).toBe(original);
    const edited = original + "ordinary addition\n";
    await buildOsFsEditTool({ approvals: gate, approvalRequired: true }).run({ path: file, oldString: turn.args.content, newString: edited }, ctx);
    expect(await readFile(join(cwd, file), "utf8")).toBe(edited);
  } finally { await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); }
});
it("uses explicit live runtime env, inline configuration and secret-header values for history", () => {
  const inline = "InertInlineConfigCredential8p", header = "InertHeaderCredential8p";
  vi.stubEnv("OPENAI_API_KEY", secret);
  const config = { llm: { activeTextProvider: "fixture", activeEmbeddingProvider: "fixture", toolTransport: "auto" as const, providers: [{ id: "fixture", kind: "openai", apiKey: inline, headers: { "X-Api-Key": header } }] } };
  const args = { content: [secret, inline, header].join(" ") };
  const turn = assistantToolCallTurn({ tool: "os.fs.write", args, reasoning: args.content, knownSecrets: runtimeKnownSecrets(config), at: 1 });
  for (const value of [secret, inline, header]) expect(JSON.stringify(turn)).not.toContain(value);
  expect(args.content).toContain(inline);
});
it.each(["finish", "reply"])("keeps %s arguments unmasked consistently with terminal tool output", tool => {
  const args = { text: secret }; const turn = assistantToolCallTurn({ tool, args, knownSecrets: [{ value: secret, label: "declared", exact: true }], at: 1 });
  if (turn.kind !== "assistant_tool_call") throw Error("wrong row"); expect(turn.args).toBe(args);
});
it("known-only deep masking keeps shapes intact and masks declared nested keys/values without mutation", () => {
  const source = { ordinary: 'const apiKey = "fixture-value-123"', [secret]: [{ text: secret }] };
  expect(maskKnownSecretsDeep(source, [])).toBe(source);
  const result = maskKnownSecretsDeep(source, [{ label: "declared", value: secret, exact: true }]);
  expect(JSON.stringify(result)).not.toContain(secret); expect(result.ordinary).toBe(source.ordinary); expect(JSON.stringify(source)).toContain(secret);
});
it("retains existing substring behavior for inferred 8–15 character environment secrets", () => {
  vi.stubEnv("OPENAI_API_KEY", "Abcdefg9");
  const turn = assistantToolCallTurn({ tool: "os.fs.write", args: { text: "prefixAbcdefg9Suffix" }, at: 1 });
  expect(JSON.stringify(turn)).not.toContain("Abcdefg9"); expect(JSON.stringify(turn)).toContain("prefix[redacted:OPENAI_API_KEY]Suffix");
});
it("keeps heuristic shape masking enabled in trace metadata", () => {
  const events: unknown[] = [], text = 'const apiKey = "test-fixture-key-123"; postgres://app:devpass123@localhost/db';
  createTraceRecorder({ sessionId: "shape", emit: event => { events.push(event); }, now: () => 1 }).beginSession({ workingDir: "/ordinary", metadata: { text } });
  expect(JSON.stringify(events)).not.toContain("test-fixture-key-123"); expect(JSON.stringify(events)).not.toContain("devpass123"); expect(JSON.stringify(events)).toContain("redacted");
});
