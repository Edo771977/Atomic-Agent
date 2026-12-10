import { pathToFileURL } from "node:url";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import type { BrowserContext, Page, Route } from "playwright-core";
import { BrowserRequestGuard } from "./browser-request-guard.js";
it("keeps a backend without a host policy unchanged", async () => {
  const context = { route: vi.fn() };
  await new BrowserRequestGuard(() => true).install(context as unknown as BrowserContext);
  expect(context.route).not.toHaveBeenCalled();
});
it("aborts a blocked host at context.route and accepts an ordinary request independently of CDP", async () => {
  let handler!: (route: Route) => Promise<void>;
  const context = { route: vi.fn(async (_pattern: string, run: (route: Route) => Promise<void>) => { handler = run; }), on: vi.fn(), routeWebSocket: vi.fn(async () => {}), pages: () => [] };
  const guard = new BrowserRequestGuard(() => true);
  guard.update({ policy: { blockedDomains: ["blocked.invalid"], allowedDomains: [] }, reader: { sessionId: "fixture", workingDir: "/project" } });
  await guard.install(context as unknown as BrowserContext);
  const page = { opener: async () => null } as unknown as Page;
  const route = (url: string) => ({ request: () => ({ url: () => url, frame: () => ({ page: () => page }), isNavigationRequest: () => false }), abort: vi.fn(), fallback: vi.fn() });
  const blocked = route("https://sub.blocked.invalid/asset"); await handler(blocked as unknown as Route);
  expect(blocked.abort).toHaveBeenCalledWith("blockedbyclient"); expect(blocked.fallback).not.toHaveBeenCalled();
  const ordinary = route("https://ordinary.invalid/asset"); await handler(ordinary as unknown as Route);
  expect(ordinary.abort).not.toHaveBeenCalled(); expect(ordinary.fallback).toHaveBeenCalledOnce();
});
it("leaves personal pages and their unattributed requests untouched", async () => {
  let handler!: (route: Route) => Promise<void>;
  const context = { route: async (_pattern: string, run: typeof handler) => { handler = run; }, on: vi.fn(), routeWebSocket: vi.fn(async () => {}), pages: () => [] };
  const guard = new BrowserRequestGuard(() => false, () => false);
  guard.update({ policy: { blockedDomains: ["blocked.invalid"], allowedDomains: [] }, reader: { sessionId: "fixture", workingDir: "/project" } });
  await guard.install(context as unknown as BrowserContext);
  for (const frame of [() => { throw Error("service worker has no frame"); }, () => ({ page: () => ({}) })]) {
    const request = { url: () => "https://blocked.invalid/asset", frame, isNavigationRequest: () => false };
    const route = { request: () => request, abort: vi.fn(), fallback: vi.fn() };
    await handler(route as unknown as Route); expect(route.abort).not.toHaveBeenCalled(); expect(route.fallback).toHaveBeenCalledOnce();
  }
});
it("keeps each page's read scope when another session becomes active", async () => {
  let handler!: (route: Route) => Promise<void>;
  const cdp = { on: vi.fn(), send: vi.fn(async (method: string) => method === "Page.getFrameTree" ? { frameTree: { frame: { id: "main" } } } : {}) };
  const context = { route: async (_pattern: string, run: typeof handler) => { handler = run; }, on: vi.fn(), routeWebSocket: vi.fn(async () => {}), pages: () => [], newCDPSession: async () => cdp };
  const page = () => ({ opener: async () => null, context: () => context, routeWebSocket: vi.fn(async () => {}) }) as unknown as Page;
  const a = page(), b = page(), guard = new BrowserRequestGuard(() => true);
  const policy = { blockedDomains: [], allowedDomains: [], localPages: (url: string, reader: { workingDir: string }) => url.startsWith(pathToFileURL(reader.workingDir).href + "/") ? null : "outside" };
  const bindingA = { policy, reader: { sessionId: "a", workingDir: join(process.cwd(), "a") } }, bindingB = { policy, reader: { sessionId: "b", workingDir: join(process.cwd(), "b") } };
  guard.update(bindingA); await guard.install(context as unknown as BrowserContext); await guard.bind(a, bindingA);
  guard.update(bindingB); await guard.bind(b, bindingB);
  for (const [owner, refused] of [[a, false], [b, true]] as const) {
    const request = { url: () => pathToFileURL(join(process.cwd(), "a", "ordinary.html")).href, frame: () => ({ page: () => owner }), isNavigationRequest: () => true };
    const route = { request: () => request, abort: vi.fn(), fallback: vi.fn() };
    await handler(route as unknown as Route);
    expect(route.abort.mock.calls.length).toBe(refused ? 1 : 0); expect(route.fallback.mock.calls.length).toBe(refused ? 0 : 1);
  }
});
it("refuses an unverifiable automatic file read and admits only the explicitly approved initial file", async () => {
  let handler!: (route: Route) => Promise<void>;
  const context = { route: async (_pattern: string, run: typeof handler) => { handler = run; }, on: vi.fn(), routeWebSocket: vi.fn(async () => {}), pages: () => [] };
  const guard = new BrowserRequestGuard(() => true);
  guard.update({ policy: { blockedDomains: [], allowedDomains: [] }, reader: { sessionId: "fixture", workingDir: "/project" } });
  await guard.install(context as unknown as BrowserContext);
  const page = { opener: async () => null } as unknown as Page;
  const url = pathToFileURL(join(process.cwd(), "ordinary.html")).href;
  const route = () => ({ request: () => ({ url: () => url, frame: () => ({ page: () => page }), isNavigationRequest: () => true }), abort: vi.fn(), fallback: vi.fn() });
  const automatic = route(); await handler(automatic as unknown as Route); expect(automatic.abort).toHaveBeenCalledOnce();
  const explicit = route(); await guard.navigate(page, url, () => handler(explicit as unknown as Route)); expect(explicit.fallback).toHaveBeenCalledOnce();
  const later = route(); await handler(later as unknown as Route); expect(later.abort).toHaveBeenCalledOnce();
});
