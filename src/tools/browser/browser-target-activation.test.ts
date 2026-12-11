import { EventEmitter } from "node:events";
import { expect, it, vi } from "vitest";
import { BrowserChildTargetGuard } from "./browser-child-target-guard.js";
class Session extends EventEmitter {
  children = new Map<string, Session>(); fail = "";
  send = vi.fn(async (method: string, _params?: any): Promise<any> => { if (method === this.fail) throw Error("inert activation failure"); return {}; });
  createChildSession(id: string) { const child = new Session(); this.children.set(id, child); return child; }
  dispose() {}
}
function fixture() {
  const root = new Session(), rawPage = new Session();
  const cdp = Object.assign(root, { detach: vi.fn(async () => {}), _connection: { toImpl: () => ({ _session: root }) } });
  const pageCdp = { _connection: { toImpl: () => ({ _session: rawPage }) }, send: vi.fn(async () => ({ targetInfo: { targetId: "owned", browserContextId: "context" } })) };
  const browser = Object.assign(new EventEmitter(), { newBrowserCDPSession: async () => cdp });
  const context = Object.assign(new EventEmitter(), { browser: () => browser });
  const page = Object.assign(new EventEmitter(), { context: () => context });
  return { root, rawPage, pageCdp, browser, page, context, cdp };
}
it.each(["page", "iframe", "worker", "shared_worker", "service_worker"])("activates and recursively pauses owned %s targets before resuming", async type => {
  const f = fixture(), guard = new BrowserChildTargetGuard();
  await guard.bind(f.page as never, f.pageCdp as never, ["http:*"], () => false);
  f.rawPage.emit("Target.attachedToTarget", { sessionId: "child", targetInfo: { targetId: "child-target", type }, waitingForDebugger: true });
  await vi.waitFor(() => expect(f.rawPage.children.get("child")?.send).toHaveBeenCalledWith("Runtime.runIfWaitingForDebugger"));
  const child = f.rawPage.children.get("child")!;
  const methods = child.send.mock.calls.map(([method]) => method);
  expect(methods).toContain("Fetch.enable");
  expect(child.send.mock.calls.some(([method, params]) => method === "Target.setAutoAttach" && (params as {filter:{type:string}[]}).filter.some(entry => entry.type === type))).toBe(true);
  expect(methods.indexOf("Fetch.enable")).toBeLessThan(methods.indexOf("Runtime.runIfWaitingForDebugger"));
  expect(child.send).toHaveBeenCalledWith("Target.setAutoAttach", expect.objectContaining({ flatten: true, waitForDebuggerOnStart: true }));
});
it("keeps protected activation failures stopped, while personal activation errors release only personal targets", async () => {
  const f = fixture(), guard = new BrowserChildTargetGuard();
  const create = f.rawPage.createChildSession.bind(f.rawPage);
  f.rawPage.createChildSession = id => { const child = create(id); child.fail = "Target.setAutoAttach"; return child; };
  await guard.bind(f.page as never, f.pageCdp as never, ["http:*"], () => false);
  f.rawPage.emit("Target.attachedToTarget", { sessionId: "failed", targetInfo: { targetId: "failed-target", type: "worker" }, waitingForDebugger: true });
  await vi.waitFor(() => expect(f.root.send).toHaveBeenCalledWith("Target.closeTarget", { targetId: "failed-target" }));
  expect(f.rawPage.children.get("failed")!.send).not.toHaveBeenCalledWith("Runtime.runIfWaitingForDebugger");
  const personalCreate = f.root.createChildSession.bind(f.root); f.root.createChildSession = id => { const child = personalCreate(id); child.fail = "Runtime.runIfWaitingForDebugger"; return child; };
  f.root.emit("Target.attachedToTarget", { sessionId: "personal", targetInfo: { targetId: "personal", type: "page" }, waitingForDebugger: true });
  await vi.waitFor(() => expect(f.root.send).toHaveBeenCalledWith("Target.detachFromTarget", { sessionId: "personal" }));
  expect(f.root.children.get("personal")!.send).not.toHaveBeenCalledWith("Fetch.enable", expect.anything());
  f.context.emit("close"); await vi.waitFor(() => expect(f.cdp.detach).toHaveBeenCalledOnce());
});
