import { describe, expect, it, vi } from "vitest";
import { cloudGateFacts, harness, spokenTo, stubRuntime } from "./rail-session-harness.js";
import { ChatOrchestrator } from "./chat-orchestrator.js";
import { makeTuiEventBus } from "./make-event-bus.js";
import type { TuiAction } from "./tui-action.js";

describe("rail and picker — Trash admission", () => {
  it("pages past Trash and private rows before filling the rail", () => {
    const stored = [
      { ...spokenTo("kept", "visible chat"), updatedAt: 1 },
      ...Array.from({ length: 45 }, (_, n) => ({
        ...spokenTo(`hidden-${n}`, "hidden sentinel"),
        updatedAt: 2 + n,
        metadata: n % 2 ? { trashed: true } : { private: true },
      })),
    ];
    const { orchestrator, rail, picker } = harness(stored);
    orchestrator.refreshRecentSessions();
    expect(rail().map(row => row.sessionId)).toEqual(["kept"]);
    orchestrator.openSessionPicker();
    expect(picker().map(row => row.sessionId)).toEqual(["kept"]);
  });

  it("does not bring the current chat in Trash back through its pin", () => {
    const stored = [spokenTo("kept", "visible chat"), spokenTo("current", "current sentinel")];
    const { orchestrator, rail, picker } = harness(stored, { pinned: ["current"] });
    orchestrator.switchSession("current");
    stored[1] = { ...stored[1]!, metadata: { trashed: true, trashedSetAt: 1_000 } };

    orchestrator.refreshRecentSessions();
    expect(rail().map(row => row.sessionId)).toEqual(["kept"]);
    orchestrator.openSessionPicker();
    expect(picker().map(row => row.sessionId)).toEqual(["kept"]);
  });

  it.each(["private", "internal"])("rejects a pinned %s chat before loading it", flag => {
    const stored = [
      spokenTo("kept", "visible chat"),
      { ...spokenTo("hidden-pin", "hidden sentinel"), metadata: { [flag]: true } },
    ];
    const load = vi.fn((id: string) => stored.find(state => state.id === id) ?? null);
    const { orchestrator, rail, picker } = harness(stored, { pinned: ["hidden-pin"], load });

    orchestrator.refreshRecentSessions();
    expect(load).not.toHaveBeenCalled();
    expect(rail().map(row => row.sessionId)).toEqual(["kept"]);
    orchestrator.openSessionPicker();
    expect(load).not.toHaveBeenCalled();
    expect(picker().map(row => row.sessionId)).toEqual(["kept"]);
  });

  it("retires a first-prompt stand-in when its saved chat enters Trash before the next refresh", () => {
    const stored = [spokenTo("kept", "visible chat")];
    const { orchestrator, rail, picker } = harness(stored);
    orchestrator.newSession();
    orchestrator.sendMessage("pending sentinel");
    expect(rail().map(row => row.sessionId)).toContain("s-new-1");
    stored.unshift({
      ...spokenTo("s-new-1", "pending sentinel"),
      metadata: { trashed: true, trashedSetAt: 1_000 },
    });

    orchestrator.refreshRecentSessions();
    expect(rail().map(row => row.sessionId)).toEqual(["kept"]);
    orchestrator.openSessionPicker();
    expect(picker().map(row => row.sessionId)).toEqual(["kept"]);
  });

  it.each(["incognito", "private"])("does not publish the first prompt of an unpersisted %s chat", flag => {
    const stored = [spokenTo("kept", "visible chat")];
    const runtime = stubRuntime(stored);
    const createSession = runtime.createSession.bind(runtime);
    vi.spyOn(runtime, "createSession").mockImplementation(input => {
      const state = createSession(input);
      if (flag === "incognito") state.incognito = { since: 1, owner: "fixture" };
      else state.metadata = { private: true };
      return state;
    });
    const bus = makeTuiEventBus();
    const actions: TuiAction[] = [];
    bus.subscribe(action => actions.push(action));
    const orchestrator = new ChatOrchestrator(runtime, bus, {
      maxSteps: 5, llamaUrl: "http://127.0.0.1:9931", readGateFacts: cloudGateFacts,
      sessionRailLayout: { read: () => ({ order: [], pinned: [] }), write: () => undefined },
    });

    orchestrator.newSession();
    orchestrator.sendMessage("UnpersistedPrivatePromptSentinel");
    orchestrator.openSessionPicker();

    expect(stored.map(state => state.id)).toEqual(["kept"]);
    const rows = actions.flatMap(action => action.type === "recent_sessions_updated" || action.type === "session_picker_opened" ? action.sessions : []);
    expect(rows.some(row => row.sessionId === "s-new-1")).toBe(false);
    expect(rows.some(row => row.preview.includes("UnpersistedPrivatePromptSentinel"))).toBe(false);
  });
});
