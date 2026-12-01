import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ApprovalGate, type ApprovalRequest } from "../../approval/index.js";
import { StructuredLogger } from "../../tracing/structured-logger.js";
import { ApprovalBridge, type ApprovalBridgeDeps, type InboundCallbackUpdate } from "./approval-bridge.js";

beforeEach(() => vi.stubGlobal("fetch", () => { throw new Error("fixture forbids network"); }));
afterEach(() => vi.unstubAllGlobals());
type ContextDeps = ApprovalBridgeDeps & { captureGrantContext?: (request: ApprovalRequest) => (() => boolean) | null };
function fixture() {
  const requests: ApprovalRequest[] = [];
  const gate = new ApprovalGate({ level: 1, emit: request => requests.push(request) });
  const api = { sendMessage: vi.fn(async (_chat: number, _text: string, _options?: unknown) => ({ message_id: 99 })),
    editMessageText: vi.fn(async () => undefined), answerCallbackQuery: vi.fn(async (_id: string, _options?: unknown) => undefined) };
  let birth = "first", routed = true;
  const timers: (() => void)[] = [];
  const bridge = new ApprovalBridge({ api, approvals: gate, ownerUserId: 42, logger: new StructuredLogger({ level: "error", sinks: [] }),
    schedule: fire => { timers.push(fire); return () => undefined; },
    captureGrantContext: request => {
      const current = gate.capturePendingGrantContext(request.approvalId); const captured = birth;
      return current === null ? null : () => current() && birth === captured && routed;
    },
  } as ContextDeps);
  const open = async (over: Partial<ApprovalRequest> = {}) => {
    const decision = gate.request({ sessionId: "chat", tool: "os.shell.run", category: "shell", reason: "inert fixture", commandShape: "git", ...over });
    const request = requests.at(-1)!; await bridge.dispatch(request, 7); return { request, decision };
  };
  const click = (id: string, kind = "s"): InboundCallbackUpdate => ({ id: "callback", from: { id: 42 }, message: { chat: { id: 7 }, message_id: 99 }, data: `appr:${id}:${kind}` });
  return { gate, api, bridge, open, click, timers, changeBirth: () => { birth = "second"; }, unroute: () => { routed = false; } };
}

it.each(["s", "a"])("accepts an offered owner %s once through the real gate", async kind => {
  const h = fixture(); const { request, decision } = await h.open();
  await h.bridge.handleCallback(h.click(request.approvalId, kind)); expect((await decision).approved).toBe(true);
  const snapshot = h.gate.sessionGrants("chat");
  expect(snapshot).toEqual(kind === "s" ? { categories: ["shell"], shapes: [] } : { categories: [], shapes: ["git"] });
  await h.bridge.handleCallback(h.click(request.approvalId, kind)); expect(h.gate.sessionGrants("chat")).toEqual(snapshot);
  h.gate.clearSessionGrants("chat"); await h.bridge.handleCallback(h.click(request.approvalId, kind));
  expect(h.gate.sessionGrants("chat")).toEqual({ categories: [], shapes: [] });
});

it.each(["owner", "no-owner", "chat", "message", "no-message", "cross-session"])("refuses a forged %s binding without consuming the genuine prompt", async mode => {
  const h = fixture(); const { request, decision } = await h.open(); const forged = h.click(request.approvalId);
  if (mode === "owner") forged.from = { id: 43 };
  if (mode === "no-owner") delete forged.from;
  if (mode === "chat") forged.message!.chat.id = 8;
  if (mode === "message") forged.message!.message_id = 100;
  if (mode === "no-message") delete forged.message;
  if (mode === "cross-session") forged.data = "appr:other-session:s";
  await h.bridge.handleCallback(forged); expect(h.gate.isPending(request.approvalId)).toBe(true);
  expect(h.gate.sessionGrants("chat").categories).toEqual([]);
  await h.bridge.handleCallback(h.click(request.approvalId)); expect((await decision).approved).toBe(true);
});

it.each(["reset", "global-reset", "birth", "routing"])("does not resurrect session authority after %s", async mode => {
  const h = fixture(); const { request, decision } = await h.open();
  if (mode === "reset") h.gate.clearSessionGrants("chat");
  if (mode === "global-reset") h.gate.clearSessionGrants();
  if (mode === "birth") h.changeBirth();
  if (mode === "routing") h.unroute();
  await h.bridge.handleCallback(h.click(request.approvalId));
  expect(h.gate.sessionGrants("chat")).toEqual({ categories: [], shapes: [] });
  if (h.gate.isPending(request.approvalId)) h.gate.reject(request.approvalId, "fixture cleanup");
  expect((await decision).approved).toBe(false);
});

it("does not transfer a pending grant to a replacement Telegram owner", async () => {
  const h = fixture(); const { request, decision } = await h.open(); h.bridge.rebind(h.api, 43);
  const click = h.click(request.approvalId); click.from = { id: 43 }; await h.bridge.handleCallback(click);
  expect(h.gate.sessionGrants("chat").categories).toEqual([]);
  if (h.gate.isPending(request.approvalId)) h.gate.reject(request.approvalId, "fixture cleanup");
  expect((await decision).approved).toBe(false);
});

it.each(["timeout", "expire", "external-answer"])("late grant stays retired after %s", async mode => {
  const h = fixture(); const { request, decision } = await h.open();
  if (mode === "timeout") h.timers[0]!();
  if (mode === "expire") h.bridge.expireAll("fixture channel revoked");
  if (mode === "external-answer") h.gate.resolve({ approvalId: request.approvalId, approved: false });
  await h.bridge.handleCallback(h.click(request.approvalId));
  expect((await decision).approved).toBe(false); expect(h.gate.sessionGrants("chat").categories).toEqual([]);
  expect(h.api.answerCallbackQuery.mock.calls.at(-1)?.[1]).not.toMatchObject({ text: "Approved for this session" });
});

it("does not offer a session grant without a host capture", async () => {
  const sent: unknown[] = [];
  const bridge = new ApprovalBridge({ api: { sendMessage: async (_id, _text, options) => { sent.push(options); return { message_id: 9 }; } },
    approvals: { resolve: () => true }, ownerUserId: 42, logger: new StructuredLogger({ level: "error", sinks: [] }), schedule: () => () => undefined });
  await bridge.dispatch({ approvalId: "unbound", sessionId: "chat", tool: "os.shell.run", category: "shell", commandShape: "git", reason: "fixture" }, 7);
  expect(JSON.stringify(sent)).not.toMatch(/appr:unbound:[sa]/); bridge.cancelAll();
});

it.each(["owner-cycle", "reset"])("does not accept an obsolete prompt that finishes delivery after %s", async mode => {
  const requests: ApprovalRequest[] = [];
  const gate = new ApprovalGate({ level: 1, emit: request => requests.push(request) });
  let release!: () => void; const sending = new Promise<void>(resolve => { release = resolve; });
  const api = { sendMessage: async () => { await sending; return { message_id: 99 }; } };
  const bridge = new ApprovalBridge({ api, approvals: gate, ownerUserId: 42, logger: new StructuredLogger({ level: "error", sinks: [] }),
    schedule: () => () => undefined, captureGrantContext: request => gate.capturePendingGrantContext(request.approvalId) });
  const decision = gate.request({ sessionId: "chat", tool: "os.shell.run", category: "shell", commandShape: "git", reason: "inert fixture" });
  const delivery = bridge.dispatch(requests[0]!, 7);
  if (mode === "owner-cycle") { bridge.rebind(api, 43); bridge.rebind(api, 42); }
  else gate.clearSessionGrants("chat");
  release(); await delivery;
  await bridge.handleCallback({ id: "callback", from: { id: 42 }, message: { chat: { id: 7 }, message_id: 99 }, data: `appr:${requests[0]!.approvalId}:s` });
  expect(gate.sessionGrants("chat").categories).toEqual([]);
  if (gate.isPending(requests[0]!.approvalId)) gate.resolve({ approvalId: requests[0]!.approvalId, approved: false });
  expect((await decision).approved).toBe(false); bridge.cancelAll();
});
