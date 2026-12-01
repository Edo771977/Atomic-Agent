import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getConfig, resetConfigCache } from "../../config/index.js";
import { createEmptySessionState } from "../../session/session-state.js";
import { StructuredLogger } from "../../tracing/structured-logger.js";
import type { AgentLoopEvent } from "../../agent/agent-contract.js";
import type { SentryClient } from "../../error-reporting/index.js";
import { GrammarError, LlmFailure, ModelError, ToolExecutionError, TransportError } from "../../llm/reliability/llm-failures.js";
import { createRuntimeTraces } from "./runtime-traces.js";

const marked = (reason: "truncated" | "empty" = "truncated", repeatedCut = "loop") =>
  Object.assign(new ModelError(reason, "inert failure", { transport: "native_tools", stage: "initial" }), { repeatedCut });
const loop = marked();
const cases = [
  { label: "a repeated model loop", error: loop, report: false },
  { label: "an unclassified wrapper of the model loop", error: new Error("wrapper", { cause: loop }), report: false },
  { label: "a repeated cut without a loop", error: marked("truncated", "cut"), report: true },
  { label: "a fresh model failure with misleading metadata", error: marked("empty"), report: true },
  { label: "a transport failure with an old loop cause", error: new TransportError("transport", null, "https://fixture.invalid", { cause: loop }), report: true },
  { label: "a grammar failure with an old loop cause", error: new GrammarError("grammar", "", { cause: loop }), report: true },
  { label: "a tool failure with an old loop cause", error: new ToolExecutionError("test.noop", "tool", { cause: loop }), report: true },
  { label: "an ordinary error", error: new Error("fixture"), report: true },
];

describe("W10.3a reporting suppression is separate from trace and event delivery", () => {
  let stateDir = "";
  beforeEach(async () => {
    stateDir = await mkdtemp(join(tmpdir(), "atomic-w103a-report-"));
    vi.stubEnv("ATOMIC_AGENT_STATE_DIR", stateDir);
    resetConfigCache();
  });
  afterEach(async () => {
    vi.restoreAllMocks(); vi.unstubAllEnvs(); resetConfigCache();
    if (stateDir) {
      expect(dirname(resolve(stateDir))).toBe(resolve(tmpdir()));
      expect(basename(stateDir)).toMatch(/^atomic-w103a-report-/);
      await rm(stateDir, { recursive: true, force: true });
    }
  });

  it.each(cases)("handles $label", ({ error, report }) => {
    const config = getConfig();
    config.tracing.trace.enabled = true;
    const traces = createRuntimeTraces(config, { handlers: { traceSinks: [() => {}] } }, new StructuredLogger({ level: "error", sinks: [] }));
    const recorder = traces.ensureRecorder(createEmptySessionState({ id: "cut-report", workingDir: stateDir }))!;
    const record = vi.spyOn(recorder, "onAgentEvent");
    const capture = vi.fn();
    const getter = vi.fn(() => ({ capture }) as unknown as SentryClient);
    const hook = vi.fn();
    const host = vi.fn();
    const routing = traces.createEventRouting({ emit: hook }, { handlers: { onAgentEvent: host } }, getter);
    routing.emitAgentLoopEventFor("cut-report", { type: "turn_started", turnIndex: 0 });
    record.mockClear(); hook.mockClear(); host.mockClear();
    const event: AgentLoopEvent = { type: "loop_failed", error, category: error instanceof LlmFailure ? error.category : "model" };
    routing.emitAgentLoopEventFor("cut-report", event);
    expect(capture).toHaveBeenCalledTimes(report ? 1 : 0);
    expect(getter).toHaveBeenCalledTimes(report ? 1 : 0);
    expect(record).toHaveBeenCalledWith(event);
    expect(hook).toHaveBeenCalledWith("cut-report", event);
    expect(host).toHaveBeenCalledWith(event, "cut-report");
  });
});
