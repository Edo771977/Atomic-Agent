/** Simulated: scenario-only deferred chats never enter recent-session storage. */
import * as configs from "../config/index.js";
import { menuRoots } from "./menu/menu-registry.js";
import { dispatchSlashCommand } from "./commands/slash-command-handler.js";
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


it.each(["list", "throw", "abort", "changed"])("scenario-only deferred chat cleanup after %s preserves new content", async mode => {
  const runtime = stubRuntime(async () => undefined), rows = new Map<string, ReturnType<typeof session>>();
  runtime.config.browser = { scenarios: { enabled: true } } as never;
  const live = vi.spyOn(configs, "getConfig").mockReturnValue(runtime.config);
  Object.assign(runtime.sessionStore, { load: (id: string) => rows.get(id) ?? null, save: vi.fn((row: ReturnType<typeof session>) => rows.set(row.id, structuredClone(row))), delete: vi.fn((id: string) => rows.delete(id)), listRecent: () => [...rows.values()] });
  runtime.runScenario = vi.fn(async (row, _command, _ui, signal) => {
    if (mode === "changed") row.latestResult = { ordinary: "keep this intact" } as never;
    if (mode === "abort") throw signal.reason ?? Error("fixture cancelled");
    if (mode === "throw") throw Error("fixture error");
    return { ok: true, text: "No saved scenarios." };
  });
  const orchestrator = new ChatOrchestrator(runtime, makeTuiEventBus(), { maxSteps: 5, llamaUrl: "http://127.0.0.1:8080", readGateFacts: cloudGateFacts });
  try { await orchestrator.scenarioCommand("list", async () => null); expect(runtime.runScenario).toHaveBeenCalledOnce(); expect(rows.size).toBe(0); expect(runtime.sessionStore.save).not.toHaveBeenCalled(); expect(runtime.sessionStore.delete).not.toHaveBeenCalled(); } finally { live.mockRestore(); }
});

it.each([[false, false], [false, true], [true, false], [true, true]])(
  "menu and human command agree at boot=%s after reload=%s", async (boot, enabled) => {
    const runtime = stubRuntime(async () => undefined);
    runtime.config.browser = { scenarios: { enabled: boot } } as never;
    const live = vi.spyOn(configs, "getConfig").mockReturnValue(runtime.config);
    runtime.runScenario = vi.fn(async () => ({ ok: true, text: "No saved scenarios." }));
    try {
      const orchestrator = new ChatOrchestrator(runtime, makeTuiEventBus(), {
        maxSteps: 5, llamaUrl: "http://127.0.0.1:8080", readGateFacts: cloudGateFacts,
      });
      const visible = () => menuRoots("session").some(item => item.id === "session.scenario");
      expect(visible()).toBe(boot);
      live.mockReturnValue({ ...runtime.config, browser: { ...runtime.config.browser, scenarios: { enabled } } });
      expect(visible()).toBe(enabled);
      expect(dispatchSlashCommand("/scenario list").scenarioCommand).toBe(enabled ? "list" : undefined);
      await orchestrator.scenarioCommand("list", async () => null);
      expect(runtime.runScenario).toHaveBeenCalledTimes(enabled ? 1 : 0);
    } finally { live.mockRestore(); }
  },
);
