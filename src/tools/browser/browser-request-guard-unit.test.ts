import { pathToFileURL } from "node:url";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import type { BrowserContext, Page } from "playwright-core";
import { BrowserRequestGuard } from "./browser-request-guard.js";
vi.mock("./browser-child-target-guard.js", () => ({ BrowserChildTargetGuard: class { async bind() {} } }));
const reader = { sessionId: "fixture", workingDir: process.cwd() };
function fixture() {
  const callbacks = new Map<string, (event: unknown) => void>();
  const cdp = { on: (name: string, callback: (event: unknown) => void) => callbacks.set(name, callback), send: vi.fn(async (method: string) => method === "Page.getFrameTree" ? { frameTree: { frame: { id: "main" } } } : {}) };
  const context = { route: vi.fn(), on: vi.fn(), routeWebSocket: vi.fn(async () => {}), pages: () => [], newCDPSession: vi.fn(async () => cdp) };
  const page = { context: () => context, routeWebSocket: vi.fn(async () => {}) } as unknown as Page;
  const paused = (url: string) => callbacks.get("Fetch.requestPaused")!({ requestId: "r", request: { url }, resourceType: "Document", frameId: "main" });
  return { cdp, context, page, paused };
}
it("keeps absent and empty policies free from any request interception", async () => {
  const f = fixture(), guard = new BrowserRequestGuard(() => true);
  await guard.install(f.context as unknown as BrowserContext);
  guard.update({ policy: { blockedDomains: [], allowedDomains: [] }, reader });
  await guard.install(f.context as unknown as BrowserContext); await guard.bind(f.page);
  expect(f.context.route).not.toHaveBeenCalled(); expect(f.context.routeWebSocket).not.toHaveBeenCalled(); expect(f.context.newCDPSession).not.toHaveBeenCalled();
});
it("limits CDP patterns to normalized blocked hosts and configures Fetch once per policy", async () => {
  const f = fixture(), guard = new BrowserRequestGuard(() => true);
  guard.update({ policy: { blockedDomains: ["b\u00fccher.de"], allowedDomains: [] }, reader });
  await guard.install(f.context as unknown as BrowserContext); await guard.bind(f.page); await guard.bind(f.page);
  const calls = f.cdp.send.mock.calls as unknown as [string, { patterns?: { urlPattern: string }[] }][];
  const fetch = calls.filter(([method]) => method === "Fetch.enable"); expect(fetch).toHaveLength(1);
  expect(fetch[0]![1].patterns?.map(p => p.urlPattern)).toContain("*://xn--bcher-kva.de/*");
  expect(JSON.stringify(fetch)).not.toContain('"urlPattern":"*"'); expect(f.context.route).not.toHaveBeenCalled();
  f.paused("https://xn--bcher-kva.de/asset"); expect(f.cdp.send).toHaveBeenLastCalledWith("Fetch.failRequest", { requestId: "r", errorReason: "BlockedByClient" });
  f.paused("https://ordinary.invalid/asset"); expect(f.cdp.send).toHaveBeenLastCalledWith("Fetch.continueRequest", { requestId: "r" });
});
it("never binds CDP or HTTP routes to personal pages", async () => {
  const f = fixture(), guard = new BrowserRequestGuard(() => false, () => false);
  guard.update({ policy: { blockedDomains: ["blocked.invalid"], allowedDomains: [], userProfile: true }, reader });
  await guard.install(f.context as unknown as BrowserContext); await guard.bind(f.page);
  expect(f.context.newCDPSession).not.toHaveBeenCalled(); expect(f.context.route).not.toHaveBeenCalled(); expect(f.context.routeWebSocket).not.toHaveBeenCalled();
});
it("keeps each page's read scope when another session becomes active", async () => {
  const a = fixture(), b = fixture(), guard = new BrowserRequestGuard(() => true);
  const policy = { blockedDomains: [], allowedDomains: [], localPages: (url: string, reader: { workingDir: string }) => url.startsWith(pathToFileURL(reader.workingDir).href + "/") ? null : "outside" };
  const bindingA = { policy, reader: { ...reader, workingDir: join(process.cwd(), "a") } }, bindingB = { policy, reader: { ...reader, workingDir: join(process.cwd(), "b") } };
  guard.update(bindingA); await guard.bind(a.page, bindingA); guard.update(bindingB); await guard.bind(b.page, bindingB);
  const url = pathToFileURL(join(process.cwd(), "a", "ordinary.html")).href;
  a.paused(url); b.paused(url);
  expect(a.cdp.send).toHaveBeenLastCalledWith("Fetch.continueRequest", { requestId: "r" });
  expect(b.cdp.send).toHaveBeenLastCalledWith("Fetch.failRequest", { requestId: "r", errorReason: "BlockedByClient" });
});
it("refuses an unverifiable file read and admits only the explicitly approved initial file", async () => {
  const f = fixture(), guard = new BrowserRequestGuard(() => true);
  guard.update({ policy: { blockedDomains: [], allowedDomains: [], localPages: () => { throw Error("unverifiable"); } }, reader }); await guard.bind(f.page);
  const url = pathToFileURL(join(process.cwd(), "ordinary.html")).href;
  f.paused(url); expect(f.cdp.send).toHaveBeenLastCalledWith("Fetch.failRequest", { requestId: "r", errorReason: "BlockedByClient" });
  await guard.navigate(f.page, url, async () => f.paused(url)); expect(f.cdp.send).toHaveBeenLastCalledWith("Fetch.continueRequest", { requestId: "r" });
  f.paused(url); expect(f.cdp.send).toHaveBeenLastCalledWith("Fetch.failRequest", { requestId: "r", errorReason: "BlockedByClient" });
});
