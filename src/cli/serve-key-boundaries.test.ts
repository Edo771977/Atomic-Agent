import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { inflateSync } from "node:zlib";
import JSZip from "jszip";
import { afterEach, expect, it, vi } from "vitest";
import { registerServeKeyForRedaction, runtimeKnownSecrets } from "../runtime/runtime-known-secrets.js";
import { compressToolResult, fullToolResult } from "../compressor/result-compressor.js";
import { StructuredLogger, type LogRecord } from "../tracing/structured-logger.js";
import { createTraceRecorder } from "../tracing/trace/trace-recorder.js";
import type { AgentLoopEvent } from "../agent/agent-loop.js";
import { createEmptySessionState } from "../session/session-state.js";
import { exportChat } from "../session/chat-export-render.js";
import { scrubError } from "../error-reporting/error-scrubber.js";
import { maskResultSecrets } from "../tools/tool-output-secrets.js";
import { buildPrompt } from "../prompt/build-prompt.js";
import { PLAIN_INSTRUCT_PROFILE } from "../llm/model-profile.js";
import { executeStep } from "../agent/step-executor.js";
import { SlotManager } from "../llm/slot-manager.js";
import { ToolRegistry } from "../tools/tool-registry.js";
import { restrictWindowsAcl } from "../config/windows-acl.js";

import { serveCommand } from "./serve-command.js";

const probe = vi.hoisted(() => ({ run: async () => {} }));
vi.mock("../config/windows-acl.js", async original => ({
  ...await original<typeof import("../config/windows-acl.js")>(),
  hasOwnerOnlyWindowsAcl: () => true,
}));
vi.mock("../runtime/bootstrap.js", () => ({
  createAgentRuntime: async () => { await probe.run(); throw new Error("fixture boot stop"); },
}));
// Exercise the real bounded stdin reader with a pipe, without replacing process.stdin.
vi.mock("./serve-api-key-input.js", async original => {
  const actual = await original<typeof import("./serve-api-key-input.js")>();
  return { ...actual, readServeKeyFromStdin: () => {
    const pipe = new PassThrough();
    pipe.end("w52OpaqueSentinel_73.serveCredential\n");
    return actual.readServeKeyFromStdin(pipe);
  } };
});

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); });
const key = "w52OpaqueSentinel_73.serveCredential";

for (const mode of ["env", "file", "stdin"] as const) {
  async function duringServe(check: () => void | Promise<void>) {
    const dir = mkdtempSync(join(tmpdir(), "w52-key-"));
    const file = join(dir, "key");
    const args: string[] = [];
    vi.stubEnv("ATOMIC_AGENT_API_KEY", mode === "env" ? key : undefined);
    if (mode === "file") {
      writeFileSync(file, key, { mode: 0o600 });
      if (process.platform === "win32") restrictWindowsAcl(file);
      args.push("--api-key-file", file);
    }
    if (mode === "stdin") args.push("--api-key-stdin");
    const stderr = vi.spyOn(process.stderr, "write").mockImplementation(() => true);
    let reached = false;
    probe.run = async () => { reached = true; await check(); };
    // serve catches boot errors: preserve an assertion failure for the test runner.
    let failed: unknown;
    const run = probe.run;
    probe.run = async () => { try { await run(); } catch (error) { failed = error; } };
    try {
      await serveCommand(args);
      if (failed) throw failed;
      expect(reached).toBe(true);
      expect(stderr.mock.calls.flat().join("")).not.toContain(key);
      expect(runtimeKnownSecrets({}).some(s => s.value === key)).toBe(false);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  }

  it(`${mode}: registers the key with the shared masker and removes the parent environment`, async () => {
    await duringServe(() => {
      expect(runtimeKnownSecrets({})).toContainEqual({ label: "serve-api-key", value: key, exact: true });
      expect(Object.hasOwn(process.env, "ATOMIC_AGENT_API_KEY")).toBe(false);
    });
  });

  it(`${mode}: masks compressed output before clipping, including terminal and cloud results`, async () => {
    await duringServe(() => {
      for (const tool of ["os.shell.run", "reply", "finish"]) {
        const result = compressToolResult({ tool, status: "ok", output: key });
        expect(JSON.stringify(fullToolResult(result))).not.toContain(key);
        expect(result.summary).toContain("redacted");
        const clipped = compressToolResult({ tool, status: "ok", output: key + "x".repeat(100) }, { maxSummaryLength: 35 });
        expect(clipped.summary).not.toContain(key.slice(0, 15));
      }
    });
  });

  it(`${mode}: masks every structured log sink`, async () => {
    await duringServe(() => {
      const records: LogRecord[] = [];
      const logger = new StructuredLogger({ level: "debug", sinks: [r => records.push(r)] });
      logger.error(key, { nested: { error: key }, stdout: key });
      expect(JSON.stringify(records)).not.toContain(key);
      expect(JSON.stringify(records)).toContain("redacted");
    });
  });

  it(`${mode}: masks nested step results before session persistence`, async () => {
    await duringServe(async () => {
      const registry = new ToolRegistry();
      registry.register({ name: "os.fs.read", description: "fixture", readonly: true,
        run: async () => compressToolResult({ tool: "os.fs.read", status: "ok", output: key, details: { nested: { stdout: key } } }) });
      const outcome = await executeStep({
        session: createEmptySessionState({ id: "w52-step", workingDir: "/fixture" }),
        toolDescriptors: [], skillCatalog: [], stepIndex: 1,
        capabilities: { platform: "win32", arch: "x64", browserChannel: "chrome", workingDir: "/fixture", hasClipboard: false, hasWmctrl: false, hasNotifications: false },
        signal: new AbortController().signal, maxTokens: 2048,
      }, {
        registry, slotManager: new SlotManager(1), profile: PLAIN_INSTRUCT_PROFILE,
        grammar: 'root ::= "fixture"', toolTransport: "grammar", toolCallAdapter: null, supportsSlotAffinity: false,
        llmComplete: async () => ({ content: '[{"tool":"os.fs.read","args":{"path":"/fixture/file"}}]', reasoningContent: "", stop: true, truncated: false, timing: { promptMs: 0, predictedMs: 0, promptTokens: 1, predictedTokens: 1 }, cacheHitTokens: 0, slotId: -1, modelId: "fixture" }),
      });
      expect(JSON.stringify(outcome.nextSession.latestResult)).not.toContain(key);
      expect(JSON.stringify(outcome.nextSession.turns)).not.toContain(key);
      expect(JSON.stringify(outcome.toolResults)).not.toContain(key);
    });
  });

  it(`${mode}: masks trace prompts, completions and tool details`, async () => {
    await duringServe(() => {
      const records: unknown[] = [];
      const rec = createTraceRecorder({ sessionId: "w52", emit: r => records.push(r) });
      const step = (event: import("../agent/step-events.js").StepEvent) => rec.onAgentEvent({ type: "llm_event", event });
      rec.onAgentEvent({ type: "turn_started", turnIndex: 0 } as AgentLoopEvent);
      rec.onAgentEvent({ type: "step_started", stepIndex: 0 } as AgentLoopEvent);
      step({ type: "prompt_captured", stepIndex: 0, tail: key, stablePrefixHash: "stable", tokens: { total: 1, stablePrefix: 0, tail: 1 }, slotId: -1, cacheReused: false });
      step({ type: "llm_raw_completion", stepIndex: 0, attempt: 1, completion: { content: key, reasoningContent: key, stop: true, truncated: false, timing: { promptMs: 0, predictedMs: 0, promptTokens: 1, predictedTokens: 1 }, cacheHitTokens: 0, slotId: -1, modelId: "fixture" } });
      step({ type: "tool_call_executed", batchIndex: 0, batchSize: 1, result: compressToolResult({ tool: "os.shell.run", status: "ok", output: key, details: { nested: { stdout: key } } }) });
      expect(records.length).toBeGreaterThan(2);
      expect(JSON.stringify(records)).not.toContain(key);
    });
  });

  it(`${mode}: never puts the key in an error report or chat export`, async () => {
    await duringServe(async () => {
      expect(JSON.stringify(scrubError(new Error(key), { source: "llm_failure" }))).not.toContain(key);
      const state = createEmptySessionState({ id: "w52", workingDir: "/fixture", metadata: { title: key } });
      state.turns.push({ kind: "user", text: key, at: 1 });
      for (const format of ["markdown", "html", "docx", "pdf"] as const) {
        const file = await exportChat(state, format, { knownSecrets: runtimeKnownSecrets({}) });
        let visible = typeof file.body === "string" ? file.body : file.body.toString();
        if (format === "docx") visible = await (await JSZip.loadAsync(file.body)).file("word/document.xml")!.async("string");
        if (format === "pdf" && Buffer.isBuffer(file.body)) {
          const pdf = file.body;
          visible = [...pdf.toString("latin1").matchAll(/<< \/Length (\d+) \/Filter \/FlateDecode >>\nstream\n/g)]
            .map(match => { const start = match.index! + match[0].length; return inflateSync(pdf.subarray(start, start + Number(match[1]))).toString("latin1"); }).join("\n");
        }
        expect(visible).not.toContain(key);
        expect(visible).toContain("redacted");
      }
    });
  });

  it(`${mode}: masks tool output in the next prompt while preserving the stable prefix`, async () => {
    await duringServe(() => {
      const result = maskResultSecrets(compressToolResult({ tool: "os.shell.run", status: "ok", output: key }), runtimeKnownSecrets({}));
      const state = createEmptySessionState({ id: "w52", workingDir: "/fixture" });
      const input: import("../prompt/build-prompt.js").BuildPromptInput = { session: state, profile: PLAIN_INSTRUCT_PROFILE, toolDescriptors: [], skillCatalog: [], capabilities: { platform: "win32", arch: "x64", browserChannel: "chrome", workingDir: "/fixture", hasClipboard: false, hasWmctrl: false, hasNotifications: false } };
      const before = buildPrompt(input);
      state.turns.push({ kind: "tool_result", tool: result.tool, status: result.status, summary: result.summary, at: 1 });
      const after = buildPrompt(input);
      expect(after.text).not.toContain(key);
      expect(after.stablePrefix).toBe(before.stablePrefix);
    });
  });
}

it("keeps overlapping serve registrations independent", () => {
  const a = registerServeKeyForRedaction(key), b = registerServeKeyForRedaction(key);
  a();
  expect(runtimeKnownSecrets({}).some(s => s.value === key)).toBe(true);
  b();
  expect(runtimeKnownSecrets({}).some(s => s.value === key)).toBe(false);
});
