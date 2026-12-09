import { expect, it } from "vitest";
import { appRendererPolicy, appRendererRequestAllowed, parseAppRendererMessage } from "./app-render-policy.js";
it("keeps the renderer inert and separates Node, credentials and session storage", () => {
  const p = appRendererPolicy("normal-app");
  expect(p).toMatchObject({ available: false, reason: "electron-renderer-not-installed", preload: null, nodeIntegration: false, contextIsolation: true, sandbox: true, credentials: "omit", persist: false });
  expect(appRendererPolicy("other-app").origin).not.toBe(p.origin);
});
it.each(["https://example.test", "http://localhost", "http://127.0.0.1", "http://10.0.0.1", "file:///inert", "javascript:void(0)", "data:text/html,ordinary"])("policy rejects network and navigation %s", url => {
  expect(appRendererRequestAllowed("normal-app", url, true)).toBe(false);
});
it("permits only the app's initial ordinary document, with no sibling app or path access", () => {
  expect(appRendererRequestAllowed("normal-app", "atomic-app://normal-app/", true)).toBe(true);
  expect(appRendererRequestAllowed("normal-app", "atomic-app://normal-app/", false)).toBe(false);
  expect(appRendererRequestAllowed("normal-app", "atomic-app://other-app/", true)).toBe(false);
  expect(appRendererRequestAllowed("normal-app", "atomic-app://normal-app/secret", true)).toBe(false);
});
it("declares no eval, fetch, workers, forms, frames, popups or top-navigation capability", () => {
  const p = appRendererPolicy("normal-app");
  expect(p.csp).toContain("connect-src 'none'"); expect(p.csp).toContain("sandbox allow-scripts");
  expect(p.csp).not.toMatch(/unsafe-eval|allow-top-navigation|allow-popups|allow-same-origin/);
  expect(p).toMatchObject({ popups: false, navigation: false, webview: false, permissions: false, downloads: false, network: "none", runtimeBridge: false });
});
it("validates only the inert ready event and rejects oversized and unknown messages", () => {
  const valid = JSON.stringify({ version: 1, type: "ready", appId: "normal-app" });
  expect(parseAppRendererMessage(valid, "normal-app")).toEqual({ version: 1, type: "ready", appId: "normal-app" });
  for (const raw of [valid + " ".repeat(4096), "{", JSON.stringify({ version: 1, type: "exec", appId: "normal-app", command: "inert" }), JSON.stringify({ version: 1, type: "ready", appId: "other-app" })]) expect(parseAppRendererMessage(raw, "normal-app")).toBeNull();
});
