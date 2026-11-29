import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { resetConfigCache } from "../config/index.js";
import type { AgentRuntime } from "../runtime/bootstrap.js";
import { TurnController } from "../runtime/turn-controller.js";
import { createEmptySessionState } from "../session/session-state.js";
import { bootstrapSidecar } from "./main.js";
import type { SidecarResponse } from "./sidecar-events.js";

const factory = vi.hoisted(() => vi.fn());
vi.mock("../runtime/bootstrap.js", () => ({ createAgentRuntime: factory }));
vi.mock("../llm/llama-server-health.js", () => ({ checkLlamaServer: async () => ({ reachable: true }) }));
let root: string;
let wire: string;
let sidecar: Awaited<ReturnType<typeof bootstrapSidecar>>;
let kept: Array<readonly [NodeJS.EventEmitter, string, ReturnType<NodeJS.EventEmitter["listeners"]>]>;
beforeEach(async () => {
  factory.mockReset();
  root = mkdtempSync(join(tmpdir(), "sidecar-replace-"));
  vi.stubEnv("ATOMIC_AGENT_STATE_DIR", root); resetConfigCache();
  wire = "";
  vi.spyOn(process.stdout, "write").mockImplementation(chunk => { wire += String(chunk); return true; });
  const streams: Array<[NodeJS.EventEmitter, string]> = [[process.stdin, "data"], [process.stdin, "end"], [process.stdout, "error"], [process.stdout, "close"]];
  kept = streams.map(([emitter, event]) => [emitter, event, emitter.listeners(event).slice()] as const);
  sidecar = await bootstrapSidecar();
});
afterEach(async () => {
  await sidecar?.shutdown();
  for (const [emitter, event, listeners] of kept ?? []) {
    for (const listener of emitter.listeners(event)) if (!listeners.includes(listener)) emitter.removeListener(event, listener as () => void);
  }
  vi.restoreAllMocks(); vi.unstubAllEnvs(); resetConfigCache();
  rmSync(root, { recursive: true, force: true });
});
function runtime(id: string) {
  const session = createEmptySessionState({ id, workingDir: root });
  return { createSession: () => session, turnController: new TurnController(), shutdown: vi.fn(async () => {}),
    executeTurn: vi.fn(async () => { throw new Error("An obsolete session must not execute"); }) };
}
function send(id: string, type: string, payload?: unknown): void {
  process.stdin.emit("data", JSON.stringify({ kind: "request", id, type, payload }) + "\n");
}
async function response(id: string): Promise<SidecarResponse> {
  let found: SidecarResponse | undefined;
  await vi.waitFor(() => {
    found = wire.trim().split("\n").map(line => JSON.parse(line) as SidecarResponse).find(frame => frame.correlationId === id);
    expect(found).toBeDefined();
  });
  return found!;
}
it("reports an inactive requested session without claiming the runtime is absent", async () => {
  const active = runtime("active");
  factory.mockResolvedValue(active as unknown as AgentRuntime);
  send("start", "start_session", { workingDir: root });
  expect(await response("start")).toMatchObject({ ok: true });
  send("wrong", "send_message", { sessionId: "private-other-session", text: "hello" });
  expect(await response("wrong")).toMatchObject({ ok: false, error: { code: "session_mismatch", message: "The requested session is not active." } });
  expect(wire).not.toContain("private-other-session");
  expect(active.executeTurn).not.toHaveBeenCalled();
});
it("reports session_busy when a delayed start replaces a session whose message is really queued", async () => {
  const slow = runtime("slow");
  const fast = runtime("fast");
  let finishStart!: (value: unknown) => void;
  const starting = new Promise(resolve => { finishStart = resolve; });
  factory.mockReturnValueOnce(starting).mockResolvedValueOnce(fast as unknown as AgentRuntime);
  send("slow-start", "start_session", { workingDir: root });
  await vi.waitFor(() => expect(factory).toHaveBeenCalledOnce());
  send("fast-start", "start_session", { workingDir: root });
  expect(await response("fast-start")).toMatchObject({ ok: true, payload: { sessionId: "fast" } });
  let release!: () => void;
  const blocked = new Promise<void>(resolve => { release = resolve; });
  const ahead = fast.turnController.enqueue({ sessionId: "fast", origin: "sidecar", run: () => blocked });
  try {
    await vi.waitFor(() => expect(fast.turnController.isBusy("fast")).toBe(true));
    send("queued", "send_message", { sessionId: "fast", text: "private-message" });
    expect(wire).not.toContain('"correlationId":"queued"');
    finishStart(slow as unknown as AgentRuntime);
    expect(await response("slow-start")).toMatchObject({ ok: true });
    release(); await ahead;
    const error = { code: "session_busy", message: "The active session changed. Submit the request again." };
    expect(await response("queued")).toMatchObject({ ok: false, error });
    expect(wire.trim().split("\n").map(line => JSON.parse(line))).toContainEqual(expect.objectContaining({ type: "error", payload: error }));
    expect(wire).not.toContain("private-message");
    expect(fast.executeTurn).not.toHaveBeenCalled();
  } finally { release(); await ahead; finishStart(slow as unknown as AgentRuntime); }
});
it.each([undefined, null, {}])("shutdown with optional payload %j disposes an active runtime", async payload => {
  const active = runtime("active"); factory.mockResolvedValue(active as unknown as AgentRuntime);
  send("start", "start_session", { workingDir: root }); await response("start");
  send("stop", "shutdown", payload);
  expect(await response("stop")).toMatchObject({ ok: true, payload: { ok: true } });
  expect(active.shutdown).toHaveBeenCalledOnce();
});
