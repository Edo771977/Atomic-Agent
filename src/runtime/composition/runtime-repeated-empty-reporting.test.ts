import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getConfig, resetConfigCache } from "../../config/index.js";
import { createEmptySessionState } from "../../session/session-state.js";
import { StructuredLogger } from "../../tracing/structured-logger.js";
import type { AgentLoopEvent } from "../../agent/agent-contract.js";
import type { SentryClient } from "../../error-reporting/index.js";
import { GrammarError, LlmFailure, ModelError, ToolExecutionError, TransportError } from "../../llm/reliability/llm-failures.js";
import { repeatedEmptyCompletionError } from "../../agent/turn/empty-completion-recovery.js";
import { createRuntimeTraces } from "./runtime-traces.js";
const first = () => new ModelError("empty", "fixture", { transport: "native_tools", stage: "initial" });
const repeated = () => repeatedEmptyCompletionError(first());
const cases = [
  { label: "a repeated empty after the one retry", error: repeated(), report: false },
  { label: "an unclassified wrapper", error: new Error("wrapper", { cause: repeated() }), report: false },
  { label: "a single empty", error: first(), report: true },
  { label: "a grammar repair empty", error: new ModelError("empty", "fixture", { transport: "grammar", stage: "repair", cause: first() }), report: true },
  { label: "a transport failure carrying an old empty", error: new TransportError("transport", null, "https://fixture.invalid", { cause: repeated() }), report: true },
  { label: "a grammar failure carrying an old empty", error: new GrammarError("grammar", "", { cause: repeated() }), report: true },
  { label: "a tool failure carrying an old empty", error: new ToolExecutionError("test.noop", "tool", { cause: repeated() }), report: true },
  { label: "a differently classified model failure", error: new ModelError("truncated", "cut", { cause: repeated() }), report: true },
];
describe("repeated empty reporting stays separate from trace and event delivery", () => {
  let stateDir = "";
  beforeEach(async () => { stateDir = await mkdtemp(join(tmpdir(), "atomic-empty-report-")); vi.stubEnv("ATOMIC_AGENT_STATE_DIR", stateDir); resetConfigCache(); });
  afterEach(async () => { vi.restoreAllMocks(); vi.unstubAllEnvs(); resetConfigCache(); await rm(stateDir, { recursive: true, force: true }); });
  it.each(cases)("handles $label", ({ error, report }) => {
    const config = getConfig(); config.tracing.trace.enabled = true;
    const traces = createRuntimeTraces(config, { handlers: { traceSinks: [() => {}] } }, new StructuredLogger({ level: "error", sinks: [] }));
    const recorder = traces.ensureRecorder(createEmptySessionState({ id: "empty-report", workingDir: stateDir }))!;
    const record = vi.spyOn(recorder, "onAgentEvent"); const capture = vi.fn();
    const getter = vi.fn(() => ({ capture }) as unknown as SentryClient); const hook = vi.fn(); const host = vi.fn();
    const routing = traces.createEventRouting({ emit: hook }, { handlers: { onAgentEvent: host } }, getter);
    routing.emitAgentLoopEventFor("empty-report", { type: "turn_started", turnIndex: 0 }); record.mockClear(); hook.mockClear(); host.mockClear();
    const event: AgentLoopEvent = { type: "loop_failed", error, category: error instanceof LlmFailure ? error.category : "model" };
    routing.emitAgentLoopEventFor("empty-report", event);
    expect(capture).toHaveBeenCalledTimes(report ? 1 : 0); expect(getter).toHaveBeenCalledTimes(report ? 1 : 0);
    expect(record).toHaveBeenCalledWith(event); expect(hook).toHaveBeenCalledWith("empty-report", event); expect(host).toHaveBeenCalledWith(event, "empty-report");
  });
});
