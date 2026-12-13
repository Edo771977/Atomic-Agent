/** Simulated: local transcription presentation and cancellation in the owning TUI. */
import { expect, it, vi } from "vitest";
import { createEmptySessionState } from "../session/session-state.js";
import type { AgentRuntime } from "../runtime/bootstrap.js";
import { ChatOrchestrator } from "./chat-orchestrator.js";
import { makeTuiEventBus } from "./make-event-bus.js";
import type { LocalTurnGateFacts } from "./local-turn-gate.js";

const cloudGateFacts = (): LocalTurnGateFacts => ({
  activeProviderIsLocal: false,
  managedMode: false,
  modelId: null,
  modelDownloaded: true,
  fallbackChainLength: 1,
});

function session(id = "s1") {
  return createEmptySessionState({ id, workingDir: "/tmp" });
}


function stubRuntime(
  runTurn: (text: string, opts: { signal: AbortSignal }) => Promise<unknown>,
): AgentRuntime {
  return {
    createSession: () => session(),
    capabilities: { workingDir: "/tmp" },
    getSessionWorkspace: () => null,
    skillRegistry: { listAll: () => [] },
    skillCatalogDropped: 0,
    // The queue tests exercise the fallback path: a steer that is always
    // refused parks every mid-run submission in the orchestrator queue.
    steer: () => false,
    runTurn: (_s: unknown, text: string, opts: { signal: AbortSignal }) =>
      runTurn(text, opts),
    turnController: {isBusy:()=>false},
    sessionStore: {
      listSummaryPage: () => [],
      countUnreadable: () => 0,
      listRecent: () => [],
      load: () => null,
    },
    approvals: { clearSessionGrants: () => undefined },
    config: {
      update: { checkOnStartup: false, repo: "x/y" },
      tracing: { trace: { dir: "/tmp", enabled: false } },
    },
    profileStore: { list: () => [] },
    skillCatalog: [],
  } as unknown as AgentRuntime;
}



it.each(["consent", "download", "process"])("never publishes a late transcript after cancel during %s", async phase => {
  const configs = await import("../config/index.js");
  const runtime = stubRuntime(vi.fn());
  runtime.config.tools = { mediaText: { enabled: true } } as never;
  const live = vi.spyOn(configs, "getConfig").mockReturnValue(runtime.config);
  const bus = makeTuiEventBus();
  const emit = vi.spyOn(bus, "emit");
  let finish!: () => void;
  runtime.runMediaText = vi.fn<NonNullable<AgentRuntime["runMediaText"]>>((_row, _path, signal) => new Promise(resolve => {
    finish = () => {
      expect(signal.aborted, phase).toBe(true);
      resolve({ status: "ok", mode: "locale", untrusted: true, incomplete: false, text: "LATE_SENTINEL", file: "a.wav" });
    };
  }));
  const orchestrator = new ChatOrchestrator(runtime, bus, { maxSteps: 5, llamaUrl: "http://127.0.0.1:8080", readGateFacts: cloudGateFacts });
  try {
    const result = orchestrator.mediaText("a.wav");
    orchestrator.abortCurrentTurn();
    finish();
    await result;
    expect(JSON.stringify(emit.mock.calls)).not.toContain("LATE_SENTINEL");
    expect(emit.mock.calls.some(([event]) => event.type === "local_operation_settled")).toBe(true);
  } finally { live.mockRestore(); }
});

it("shows masked audio only in the chat and never triggers a model turn or save", async () => {
  const configs = await import("../config/index.js");
  const infer = vi.fn(), runtime = stubRuntime(infer);
  runtime.config.tools = { mediaText: { enabled: true } } as never;
  const live = vi.spyOn(configs, "getConfig").mockReturnValue(runtime.config);
  const save = vi.fn();
  Object.assign(runtime.sessionStore, { save });
  const bus = makeTuiEventBus();
  const emit = vi.spyOn(bus, "emit");
  runtime.runMediaText = vi.fn<NonNullable<AgentRuntime["runMediaText"]>>(async () => ({ status: "ok", mode: "locale", untrusted: true, incomplete: false,
    text: "ORDINARY_SPEECH [redacted:credential]", file: "sub/voce città.wav" }));
  const orchestrator = new ChatOrchestrator(runtime, bus, { maxSteps: 5, llamaUrl: "http://127.0.0.1:8080", readGateFacts: cloudGateFacts });
  try {
    await orchestrator.mediaText("sub/voce città.wav");
    expect(emit).toHaveBeenCalledWith({ type: "system_message", text: expect.stringMatching(
      /Dati non fidati · trascritto su questo computer.*sub\/voce città\.wav\nORDINARY_SPEECH \[redacted:credential\]/,
    ) });
    expect(JSON.stringify(emit.mock.calls.filter(([event]) => event.type !== "system_message"))).not.toContain("ORDINARY_SPEECH");
    expect(infer).not.toHaveBeenCalled();
    expect(save).not.toHaveBeenCalled();
  } finally { live.mockRestore(); }
});
